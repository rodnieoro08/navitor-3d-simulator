// Base unit for the FlexNav bench. Board: any ESP32-S3 with native USB. Teaching use only.
// Arduino IDE: "esp32" board package by Espressif (3 or 4), USB CDC On Boot = Enabled. No extra library.
// It takes each line from the handle, adds how far the catheter has been pushed in, and passes it to the computer by USB.
// With no handle connected it stays silent, so the simulator says "No signal" instead of showing a handle that is not there.
// Pin numbers are GPIO numbers. On a Seeed XIAO ESP32S3 they are 5 = D4, 6 = D5, 8 = D9, 9 = D10.
//
//   Cable to the handle     4 wires: 5V, GND, handle pin 6 to base pin 6, one spare. The diode in the 5V wire is described in firmware/flexnav_handle. Never plug a USB cable into the handle board while this cable is connected
//   Bus (SDA 8, SCL 9)      AS5600 0x36 behind the roller under the catheter. Its DIR pin to GND, or to 3V3 if the distance falls when the catheter is pushed in
//   Pin 5                   status light, 330 Ohm to GND: steady = both work, slow blink = no handle, fast blink = no roller sensor
#include <Wire.h>
#include <esp_random.h>
#include "handle_core.h"

const int SDA_PIN = 8, SCL_PIN = 9, LIGHT = 5, HANDLE_RX = 6;
const uint8_t AS5600 = 0x36;
const float ROLLER_MM = 20.0f;  // the simulator's push gain corrects the rest

Unwrap shaft;
bool rollerOk = false;
uint16_t bootId = 0;
char in[160];
int inLen = 0;
uint32_t lastHandle = 0;

bool readRoller() {  // status 0x0B, raw angle 0x0C-0x0D; status bit 5 = a magnet is present
  Wire.beginTransmission(AS5600);
  Wire.write(0x0B);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom((int)AS5600, 3) != 3) return false;
  uint8_t s = Wire.read(), hi = Wire.read(), lo = Wire.read();
  if (!(s & 0x20)) return false;
  shaft.add(((hi & 0x0F) << 8) | lo);
  return true;
}

void forward() {
  Reading r;
  if (!parseLine(in, r)) return;
  lastHandle = millis();
  r.boot ^= bootId;  // a restart of either board starts its counts again
  r.adv = shaftHundredths(shaft.total, ROLLER_MM);
  r.sensors = rollerOk ? r.sensors | S_SHAFT : r.sensors & ~S_SHAFT;
  char out[140];
  int n = formatLine(out, sizeof out, r);
  if (n) Serial.write((const uint8_t *)out, n);
}

void setup() {
  Serial.begin(115200);
  Serial.setTxTimeoutMs(0);  // never wait for a computer that is not listening
  Serial1.begin(230400, SERIAL_8N1, HANDLE_RX, -1);
  Wire.begin(SDA_PIN, SCL_PIN, 400000);
  pinMode(LIGHT, OUTPUT);
  bootId = esp_random();
}

void loop() {
  static uint32_t last = 0;
  uint32_t us = micros();
  if (us - last >= 1000) {  // 1000 times a second
    last = us;
    rollerOk = readRoller();
  }
  while (Serial1.available()) {
    char c = Serial1.read();
    if (c == '\n') { in[inLen] = 0; forward(); inLen = 0; }
    else if (inLen < (int)sizeof in - 1) in[inLen++] = c;
    else inLen = 0;
  }
  uint32_t t = millis();
  bool handle = lastHandle && t - lastHandle < 300;
  digitalWrite(LIGHT, !handle ? (t / 500) % 2 : !rollerOk ? (t / 100) % 2 : 1);
}
