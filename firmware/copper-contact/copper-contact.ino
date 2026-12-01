// UNO R3: one pad to D2 (player A) or D3 (player B); the other pad in each pair to GND.
// CC1, 9600 8N1. No third-party libraries, dynamic Strings, or blocking delays.
#include <Arduino.h>
#include <string.h>
#include <stdio.h>

const uint8_t contactPins[] = {2, 3};
struct Contact {
  bool rawDown, stableDown, readyOpen;
  uint32_t candidateAt, openAt, sequence;
};
Contact pads[2];
char line[129], nonce[41] = "";
uint8_t lineLength = 0;
bool discardLine = false, connected = false;

uint32_t heartbeatAt = 0, pollAt = 0;
char tx[256];
uint16_t txRead = 0, txWrite = 0;

void enqueue(const char *message) {
  size_t length = strlen(message);
  if (length >= (txRead + 255 - txWrite) % 256) { connected = false; txRead = txWrite = 0; return; }
  while (*message) { tx[txWrite] = *message++; txWrite = (txWrite + 1) % 256; }
}
void stateMessage(const char *kind, uint32_t now, uint8_t channel, bool edge) {
  if (!connected) return;
  Contact &pad = pads[channel];
  char message[128];
  snprintf(message, sizeof(message), "CC1 %s %s %lu %lu %u %s\n", kind, nonce,
    (unsigned long)++pad.sequence, (unsigned long)now, (unsigned)channel,
    edge ? (pad.stableDown ? "DOWN" : "UP") : (pad.stableDown ? "1" : "0"));
  enqueue(message);
}
void hello(uint32_t now) {
  if (strncmp(line, "CC1 HELLO ", 10) != 0) return;
  const char *value = line + 10;
  size_t length = strlen(value); if (length < 1 || length > 40) return;
  for (size_t i = 0; i < length; ++i) {
    char c = value[i]; if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-')) return;
  }
  strcpy(nonce, value); txRead = txWrite = 0; connected = true;
  char message[96]; snprintf(message, sizeof(message), "CC1 READY %s 2 %lu\n", nonce, (unsigned long)now);
  enqueue(message);
  for (uint8_t i = 0; i < 2; ++i) {
    Contact &pad = pads[i];
    pad.rawDown = pad.stableDown = digitalRead(contactPins[i]) == LOW;
    pad.readyOpen = false; pad.candidateAt = pad.openAt = now; pad.sequence = 0;
    stateMessage("STATE", now, i, false);
  }
  heartbeatAt = now;
}
void setup() {
  for (uint8_t i = 0; i < 2; ++i) pinMode(contactPins[i], INPUT_PULLUP);
  Serial.begin(9600);
}
void samplePad(uint8_t channel, uint32_t now) {
  Contact &pad = pads[channel];
  bool down = digitalRead(contactPins[channel]) == LOW;
  if (down != pad.rawDown) { pad.rawDown = down; pad.candidateAt = now; }
  if (pad.rawDown != pad.stableDown && now - pad.candidateAt >= (pad.rawDown ? 8UL : 15UL)) {
    pad.stableDown = pad.rawDown;
    if (!pad.stableDown) pad.openAt = now;
    if (pad.readyOpen) stateMessage("EDGE", now, channel, true);
  }
  if (!pad.stableDown && !pad.rawDown && now - pad.openAt >= 100) pad.readyOpen = true;
}
void loop() {
  uint32_t now = millis();
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n') { if (!discardLine) { line[lineLength] = 0; hello(now); } lineLength = 0; discardLine = false; }
    else if (c != '\r') { if ((uint8_t)c > 127 || lineLength >= 128) discardLine = true; else if (!discardLine) line[lineLength++] = c; }
  }
  if (now - pollAt >= 1) {
    pollAt = now;
    for (uint8_t i = 0; i < 2; ++i) samplePad(i, now);
  }
  if (connected && now - heartbeatAt >= 500) {
    heartbeatAt = now;
    for (uint8_t i = 0; i < 2; ++i) stateMessage("STATE", now, i, false);
  }
  // Drain only when the UART has space, so switch polling never waits for printing.
  while (txRead != txWrite && Serial.availableForWrite() > 0) { Serial.write(tx[txRead]); txRead = (txRead + 1) % 256; }
}
