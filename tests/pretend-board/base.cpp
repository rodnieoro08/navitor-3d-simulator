// Runs the base unit's program on the pretend board. Prints the lines that it sends, and "#part ..." with what else can be seen. Used by tests/firmware.mjs
#include "Wire.h"
#include "../../firmware/flexnav_base/flexnav_base.ino"
#include <functional>
#include <stdlib.h>
static const int WIRED[][3] = {{8, 9, -1}, {41, 40, -1}, {3, 4, 7}};   // SDA, SCL and the pin that powers the plug, from the makers' own pin files. Not taken from the program, so that a slip there shows
static Reading handle;
static int blinks = 0;
static void run(int ms, double turns = 0, bool withHandle = false) {
  const uint64_t from = world.us, to = from + ms * 1000ull; const double was = world.turns; uint64_t next = from; int level = world.level[LIGHT]; blinks = 0;
  while (world.us < to) {
    world.turns = was + turns * (double)(world.us - from) / (ms * 1000.0);
    if (withHandle && world.us >= next) { next += 10000; char b[140]; handle.seq++; handle.ms = millis(); handle.roll += 5; Serial1.arrives(std::string(b, formatLine(b, sizeof b, handle))); }
    loop(); world.us += 20;
    if (world.level[LIGHT] != level) { level = !level; blinks++; }
  }
  world.turns = was + turns;
}
static void show(const char *part) { printf("#part %s blinks=%d light=%d colour=%06X pin=%d\n%s", part, blinks, world.level[LIGHT], world.colour, world.colourPin, Serial.out.c_str()); Serial.out.clear(); }
int main(int, char **argv) {
  const std::string what = argv[1]; const int *w = WIRED[atoi(argv[2])];
  world.sda = w[0]; world.scl = w[1]; world.power = w[2]; handle.boot = 77; handle.sensors = S_ROLL;
  world.plugged = what != "nosensor" && what != "busy"; world.magnet = what != "nomagnet";
  setup(); run(400); show("start"); run(1000); show("still");
  if (what == "alone") { run(1000, 2); show("pushed"); run(1000, -2); show("pulled"); }
  if (what == "handle") { run(1000, 1, true); show("both"); run(2000); show("gone"); run(1000, 0, true); show("back"); }
  if (what == "busy") { run(1000, 0, true); show("both"); }
  if (what == "cable") { world.plugged = false; run(1000, 0.4); show("out"); world.plugged = true; run(400); show("in"); run(1000, 1); show("pushed"); }
}
