// Just enough of an ESP32-S3 to run firmware/flexnav_base on a computer: a clock, pins, two serial ports, and an I2C bus with one roller sensor on it.
#pragma once
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <string>
#define OUTPUT 3
#define HIGH 1
#define SERIAL_8N1 0
struct World {
  uint64_t us = 1000;                                     // the clock
  int level[64] = {}, colourPin = -1;                     // what the program has written to each pin
  uint32_t colour = 0;
  int sda = 8, scl = 9, power = -1;                       // where the sensor hangs, and the pin that has to be high for it
  bool plugged = true, magnet = true;
  double turns = 0.3;                                     // of the roller
} world;
inline uint32_t micros() { return (uint32_t)world.us; }
inline uint32_t millis() { return (uint32_t)(world.us / 1000); }
inline void pinMode(int, int) {}
inline void digitalWrite(int pin, int v) { world.level[pin] = v; }
inline void rgbLedWrite(int pin, int r, int g, int b) { world.colourPin = pin; world.colour = r << 16 | g << 8 | b; world.us += 40; }
struct Port {
  std::string in, out; size_t room = 256;                 // more than fits is lost, as in the real chip
  void begin(long, int = 0, int = -1, int = -1) {} void setTxTimeoutMs(int) {} void setRxBufferSize(size_t n) { room = n; }
  int available() { return (int)in.size(); } int read() { char c = in[0]; in.erase(0, 1); return c; }
  void write(const uint8_t *b, int n) { out.append((const char *)b, n); } void arrives(const std::string &s) { in += s.substr(0, room > in.size() ? room - in.size() : 0); }
} Serial, Serial1;
struct TwoWire {
  int sda = -1, scl = -1, addr = 0, reg = 0, at = 0, n = 0, wait = 50; uint8_t buf[8];
  void begin(int d, int c, long) { sda = d; scl = c; } void end() { sda = scl = -1; } void setTimeOut(int ms) { wait = ms; }
  bool there() { bool ok = world.plugged && addr == 0x36 && sda == world.sda && scl == world.scl && (world.power < 0 || world.level[world.power]); world.us += ok ? 60 : wait * 1000; return ok; }   // the worst case: a bus without an answer costs the whole wait
  void beginTransmission(int a) { addr = a; } void write(int v) { reg = v; } int endTransmission(bool = true) { return there() ? 0 : 2; }
  int requestFrom(int a, int k) { addr = a; if (!there()) return 0; int raw = (int)floor((world.turns - floor(world.turns)) * 4096); buf[0] = world.magnet ? 0x20 : 0x10; buf[1] = raw >> 8; buf[2] = raw & 255; at = 0; return n = k; }
  int read() { return at < n ? buf[at++] : -1; }
} Wire;
