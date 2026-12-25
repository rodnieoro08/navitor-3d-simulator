// Base unit for the FlexNav bench. Board: any ESP32-S3 with native USB. Teaching use only.
// Arduino IDE: "esp32" board package by Espressif (3.1 or newer), USB CDC On Boot = Enabled. No extra library.
// Without the Arduino IDE: firmware/make-uf2.mjs turns the compiled program into a file that is dragged onto the drive of an Adafruit board.
// It measures how far the catheter has been pushed in and tells the computer by USB, 100 lines a second.
// By itself it sends only that: every other control stays on the screen, or with the camera that reads the handle's window.
// With a handle board on its cable it takes each line from there, adds the catheter and passes it on. If that board then goes
// quiet, it stays silent too, so that the simulator pauses the case.
//
//   Roller sensor           AS5600 0x36 behind the roller that rides on the catheter. The program looks for it in all PLACES by itself.
//                           Its DIR pin to GND (the Adafruit board has that already), or to 3V3 if the distance falls when the catheter is pushed in
//   Cable to the handle     4 wires: 5V, GND, handle pin 6 to base pin 6, one spare. The diode in the 5V wire is described in firmware/flexnav_handle. Never plug a USB cable into the handle board while this cable is connected
//   Pin 5                   status light, 330 Ohm to GND: steady = all works, slow blink = the handle board has gone, fast blink = the roller sensor or its magnet is missing
//   Colour light            on boards that have one, the same in green, amber and red. It stays dark until the roller sensor has been found
// Pin numbers are GPIO numbers. On a Seeed XIAO ESP32S3 they are 5 = D4, 6 = D5, 8 = D9, 9 = D10.
#include <Wire.h>
#include <esp_random.h>
#include "handle_core.h"

struct Place { int8_t sda, scl, sensorPower, colour, colourPower; };  // pins, -1 = there is none
const Place PLACES[] = {
    {8, 9, -1, -1, -1},    // wires of your own, as on a Seeed XIAO ESP32S3
    {41, 40, -1, 39, 38},  // the small plug of an Adafruit QT Py ESP32-S3
    {3, 4, 7, 33, 21},     // the small plug of an Adafruit Feather ESP32-S3
};
const int LIGHT = 5, HANDLE_RX = 6;
const uint8_t AS5600 = 0x36;
const float ROLLER_MM = 20.5f;  // across the rubber ring. The simulator's push gain corrects the rest

const Place *place = nullptr;  // where the sensor was last found
bool found = false;            // it answers there
Unwrap shaft;
uint32_t lastGood = 0, lastHandle = 0;
bool rollerOk = false;
uint16_t bootId = 0;
char in[160];
int inLen = 0;

void look() {  // tries one place at each call
  static unsigned i = 0;
  const Place &p = PLACES[i];
  i = (i + 1) % (sizeof PLACES / sizeof PLACES[0]);
  if (p.sensorPower >= 0) {  // it answers only on the next round, when it has started
    pinMode(p.sensorPower, OUTPUT);
    digitalWrite(p.sensorPower, HIGH);
  }
  Wire.end();
  Wire.begin(p.sda, p.scl, 400000);
  Wire.setTimeOut(5);  // ms, so that a dead bus does not hold up the lines of the handle
  Wire.beginTransmission(AS5600);
  if (Wire.endTransmission() != 0) return;
  place = &p;
  found = true;
  if (p.colourPower >= 0) {
    pinMode(p.colourPower, OUTPUT);
    digitalWrite(p.colourPower, HIGH);
  }
}

void readRoller() {  // status 0x0B, raw angle 0x0C-0x0D; status bit 5 = a magnet is present
  static int missed = 0;
  Wire.beginTransmission(AS5600);
  Wire.write(0x0B);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom((int)AS5600, 3) != 3) {
    if (++missed >= 20) { missed = 0; found = false; }  // its cable is out
    return;
  }
  missed = 0;
  uint8_t s = Wire.read(), hi = Wire.read(), lo = Wire.read();
  if (!(s & 0x20)) return;
  if (!rollerOk) shaft.started = false;  // nobody knows how far it turned meanwhile
  shaft.add(((hi & 0x0F) << 8) | lo);
  lastGood = millis();
}

void tell(Reading r) {  // r: what the handle board said, or nothing but the time
  r.boot ^= bootId;     // a restart of either board starts its counts again
  r.adv = shaftHundredths(shaft.total, ROLLER_MM);
  r.sensors = rollerOk ? r.sensors | S_SHAFT : r.sensors & ~S_SHAFT;
  char out[140];
  int n = formatLine(out, sizeof out, r);
  if (n) Serial.write((const uint8_t *)out, n);
}

void light(bool on, uint32_t colour) {  // 0xRRGGBB
  static uint32_t last = 1;             // none of the colours used, so that the first one is always sent
  digitalWrite(LIGHT, on);
  if (!on) colour = 0;
  if (!place || place->colour < 0 || colour == last) return;
  last = colour;
  rgbLedWrite(place->colour, colour >> 16, (colour >> 8) & 255, colour & 255);
}

void setup() {
  Serial.begin(115200);
  Serial.setTxTimeoutMs(0);  // never wait for a computer that is not listening
  Serial1.setRxBufferSize(1024);
  Serial1.begin(230400, SERIAL_8N1, HANDLE_RX, -1);
  pinMode(LIGHT, OUTPUT);
  bootId = esp_random();
}

void loop() {
  static uint32_t fast = 0, tried = 0, said = 0, count = 0;
  if (!found && millis() - tried >= 50) {
    look();
    tried = millis();
  }
  if (found && micros() - fast >= 1000) {  // 1000 times a second
    fast = micros();
    readRoller();
  }
  uint32_t t = millis();
  rollerOk = lastGood && t - lastGood < 30;
  while (Serial1.available()) {
    char c = Serial1.read();
    if (c != '\n') {
      if (inLen < (int)sizeof in - 1) in[inLen++] = c;
      else inLen = 0;
      continue;
    }
    in[inLen] = 0;
    inLen = 0;
    Reading r;
    if (!parseLine(in, r)) continue;
    lastHandle = t;
    tell(r);
  }
  if (!lastHandle && t - said >= 10) {  // no handle board since the start
    said = t;
    Reading r;
    r.seq = count++;
    r.ms = t;
    tell(r);
  }
  if (lastHandle && t - lastHandle >= 300) light((t / 500) % 2, 0x281000);
  else if (!rollerOk) light((t / 100) % 2, 0x280000);
  else light(true, 0x002800);
}
