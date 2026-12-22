// Parts that need no hardware, so they can be tested on a computer (tests/firmware.mjs).
// Line format: see src/handle/protocol.js
#pragma once
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

enum Sensor : uint8_t { S_WHEEL = 1, S_MICRO = 2, S_SLIDE = 4, S_ROLL = 8, S_SHAFT = 16, S_LOCK = 32 };

struct Reading {
  uint32_t seq = 0, ms = 0;
  int32_t wheel = 0, micro = 0;  // encoder counts since power-up, 4096 per roller turn
  int32_t slide = 0;             // 0.1 mm
  uint8_t buttons = 0;           // bit 0: lock button
  int32_t roll = 0;              // 0.01 degree
  int32_t adv = 0, twist = 0;    // shaft sensor, stage 2
  uint8_t sensors = 0;
  uint16_t boot = 0;  // drawn at power-up, so the computer can tell that the counts began again
};

inline uint8_t crc8(const char *s, int n) {
  uint8_t c = 0;
  for (int i = 0; i < n; i++) {
    c ^= (uint8_t)s[i];
    for (int b = 0; b < 8; b++) c = (c & 0x80) ? (uint8_t)((c << 1) ^ 0x07) : (uint8_t)(c << 1);
  }
  return c;
}

// Returns the length, or 0 if the buffer is too small.
inline int formatLine(char *out, int size, const Reading &r) {
  int n = snprintf(out, size, "H1,%lu,%lu,%ld,%ld,%ld,%u,%ld,%ld,%ld,%u,%u", (unsigned long)r.seq, (unsigned long)r.ms,
                   (long)r.wheel, (long)r.micro, (long)r.slide, r.buttons, (long)r.roll, (long)r.adv, (long)r.twist, r.sensors, r.boot);
  if (n <= 0 || n + 5 > size) return 0;
  return n + snprintf(out + n, size - n, "*%02X\n", crc8(out, n));
}

// Reads a line made by formatLine. False if it was damaged on the way.
inline bool parseLine(const char *line, Reading &r) {
  const char *star = strrchr(line, '*');
  if (!star || strncmp(line, "H1,", 3) != 0) return false;
  unsigned sum, buttons, sensors, boot;
  if (sscanf(star + 1, "%2X", &sum) != 1 || crc8(line, (int)(star - line)) != sum) return false;
  unsigned long seq, ms;
  long wheel, micro, slide, roll, adv, twist;
  if (sscanf(line, "H1,%lu,%lu,%ld,%ld,%ld,%u,%ld,%ld,%ld,%u,%u*", &seq, &ms, &wheel, &micro, &slide, &buttons, &roll, &adv, &twist, &sensors, &boot) != 11) return false;
  r.seq = seq; r.ms = ms; r.wheel = wheel; r.micro = micro; r.slide = slide; r.buttons = buttons;
  r.roll = roll; r.adv = adv; r.twist = twist; r.sensors = sensors; r.boot = boot;
  return true;
}

// Adds up a 0-4095 angle over many turns. Right as long as the roller turns less than half a turn between two readings.
struct Unwrap {
  bool started = false;
  int last = 0;
  int32_t total = 0;
  void add(int raw) {
    if (started) {
      int d = raw - last;
      if (d > 2048) d -= 4096;
      if (d < -2048) d += 4096;
      total += d;
    }
    last = raw;
    started = true;
  }
};

// Counts of a roller of that diameter, as 0.01 mm of catheter.
inline int32_t shaftHundredths(int32_t counts, float roller_mm) {
  return (int32_t)lroundf(counts * (3.14159265f * roller_mm * 100 / 4096));
}

// Turn of the handle about its long axis (sensor x axis), from gravity. No drift. Needs the handle to lie roughly level.
struct Roll {
  bool started = false;
  float last = 0, total = 0, smooth = 0;
  bool add(float ay, float az) {  // in g. false: the handle points too far up or down to tell
    if (ay * ay + az * az < 0.25f) { started = false; return false; }
    float a = atan2f(ay, az) * 57.29578f;
    if (started) {
      float d = a - last;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      total += d;
    }
    last = a;
    started = true;
    smooth += (total - smooth) * 0.15f;
    return true;
  }
};
