// Clip-on sensor board for a FlexNav handle. Board: any ESP32-S3 with native USB. Teaching use only.
// Arduino IDE: "esp32" board package by Espressif, USB CDC On Boot = Enabled, library "STM32duino VL53L4CD".
// It sends one text line 100 times a second by USB and 50 times a second by Bluetooth. The computer does the calibration.
//
//   Bus A (SDA 8, SCL 9)    wheel AS5600 0x36, slide VL53L4CD 0x29, tilt LSM6DSOX 0x6A
//   Bus B (SDA 17, SCL 18)  MICRO wheel AS5600 0x36 (same fixed address, so it needs its own bus)
//   Pin 6                   the same line for the base unit (firmware/flexnav_base), 230400 baud
//   Pin 4                   thin force sensor on the lock button: 3V3 - sensor - pin 4 - 10 kOhm - GND
#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <Wire.h>
#include <vl53l4cd_class.h>
#include "handle_core.h"

const int SDA_A = 8, SCL_A = 9, SDA_B = 17, SCL_B = 18, LOCK_PIN = 4, BASE_TX = 6;
const uint8_t AS5600 = 0x36, LSM6 = 0x6A;
const char *UART_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e", *UART_TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

VL53L4CD tof(&Wire, -1);
Unwrap wheelTurns, microTurns;
Roll roll;
Reading now;
bool hasImu = false, hasTof = false, lockDown = false;
int lockRest = 0;
BLECharacteristic *tx = nullptr;
volatile bool bleOn = false;

struct Conn : BLEServerCallbacks {
  void onConnect(BLEServer *) override { bleOn = true; }
  void onDisconnect(BLEServer *s) override { bleOn = false; s->startAdvertising(); }
};

bool readRegs(TwoWire &w, uint8_t addr, uint8_t reg, uint8_t *out, int n) {
  w.beginTransmission(addr);
  w.write(reg);
  if (w.endTransmission(false) != 0 || w.requestFrom((int)addr, n) != n) return false;
  for (int i = 0; i < n; i++) out[i] = w.read();
  return true;
}

void writeReg(TwoWire &w, uint8_t addr, uint8_t reg, uint8_t v) {
  w.beginTransmission(addr);
  w.write(reg);
  w.write(v);
  w.endTransmission();
}

// Status 0x0B and the raw angle 0x0C-0x0D. Status bit 5 = a magnet is present.
bool readAngle(TwoWire &w, Unwrap &u) {
  uint8_t b[3];
  if (!readRegs(w, AS5600, 0x0B, b, 3) || !(b[0] & 0x20)) return false;
  u.add(((b[1] & 0x0F) << 8) | b[2]);
  return true;
}

void setBit(uint8_t bit, bool on) { now.sensors = on ? now.sensors | bit : now.sensors & ~bit; }

void readSlide() {
  static uint32_t seen = 0;
  uint8_t ready = 0;
  if (hasTof && tof.VL53L4CD_CheckForDataReady(&ready) == 0 && ready) {
    VL53L4CD_Result_t r;
    tof.VL53L4CD_ClearInterrupt();
    if (tof.VL53L4CD_GetResult(&r) == 0 && r.range_status == 0) {
      static float mm = -1;
      mm = mm < 0 ? r.distance_mm : mm + (r.distance_mm - mm) * 0.4f;
      now.slide = lroundf(mm * 10);
      seen = millis();
    }
  }
  setBit(S_SLIDE, seen && millis() - seen < 300);
}

void readTilt() {
  uint8_t b[6];
  bool ok = hasImu && readRegs(Wire, LSM6, 0x28, b, 6);
  if (ok) {
    float ay = (int16_t)(b[2] | b[3] << 8) * 0.000061f, az = (int16_t)(b[4] | b[5] << 8) * 0.000061f;  // +-2 g range
    ok = roll.add(ay, az);
    now.roll = lroundf(roll.smooth * 100);
  }
  setBit(S_ROLL, ok);
}

void readLock() {  // two levels, so a resting thumb does not flicker
  int v = analogRead(LOCK_PIN) - lockRest;
  if (v > 700) lockDown = true;
  if (v < 350) lockDown = false;
  now.buttons = lockDown ? 1 : 0;
}

void setup() {
  Serial.begin(115200);
  Serial.setTxTimeoutMs(0);  // never wait for a computer that is not listening
  Serial1.begin(230400, SERIAL_8N1, -1, BASE_TX);
  Wire.begin(SDA_A, SCL_A, 400000);
  Wire1.begin(SDA_B, SCL_B, 400000);
  uint8_t id = 0;
  hasImu = readRegs(Wire, LSM6, 0x0F, &id, 1) && id == 0x6C;
  if (hasImu) writeReg(Wire, LSM6, 0x10, 0x40);  // accelerometer on, 104 Hz, +-2 g
  tof.begin();
  hasTof = tof.InitSensor() == 0;
  if (hasTof) {
    tof.VL53L4CD_SetRangeTiming(20, 0);
    tof.VL53L4CD_StartRanging();
  }
  long sum = 0;
  for (int i = 0; i < 64; i++) { sum += analogRead(LOCK_PIN); delay(2); }  // do not touch the lock button at power-up
  lockRest = sum / 64;
  setBit(S_LOCK, lockRest < 2500);  // higher: the sensor is squeezed or shorted

  BLEDevice::init("FlexNav handle");
  BLEDevice::setMTU(185);
  BLEServer *srv = BLEDevice::createServer();
  srv->setCallbacks(new Conn());
  BLEService *s = srv->createService(UART_SERVICE);
  tx = s->createCharacteristic(UART_TX, BLECharacteristic::PROPERTY_NOTIFY);
  tx->addDescriptor(new BLE2902());
  s->start();
  BLEDevice::getAdvertising()->addServiceUUID(UART_SERVICE);
  BLEDevice::startAdvertising();
}

void loop() {
  static uint32_t fast = 0, slow = 0;
  uint32_t us = micros();
  if (us - fast >= 2000) {  // 500 times a second
    fast = us;
    setBit(S_WHEEL, readAngle(Wire, wheelTurns));
    setBit(S_MICRO, readAngle(Wire1, microTurns));
  }
  if (millis() - slow < 10) return;
  slow = millis();
  readSlide();
  readTilt();
  readLock();
  now.ms = slow;
  now.wheel = wheelTurns.total;
  now.micro = microTurns.total;
  char line[140];
  int n = formatLine(line, sizeof line, now);
  if (n) {
    Serial.write((const uint8_t *)line, n);
    Serial1.write((const uint8_t *)line, n);
    if (bleOn && now.seq % 2 == 0) { tx->setValue((uint8_t *)line, n); tx->notify(); }
  }
  now.seq++;
}
