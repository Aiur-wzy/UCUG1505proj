// UNO R3: D2 -> copper pad A; GND -> pad B. Never bridge 5V to GND.
// CC1, 9600 8N1. No third-party libraries, dynamic Strings, or blocking delays.
#include <Arduino.h>
#include <string.h>
#include <stdio.h>

const uint8_t CONTACT_PIN = 2;
char line[129], nonce[41] = "";
uint8_t lineLength = 0;
bool discardLine = false, connected = false, readyOpen = false;
bool rawDown = false, stableDown = false;
uint32_t candidateAt = 0, openAt = 0, heartbeatAt = 0, pollAt = 0, sequence = 0;
char tx[256];
uint16_t txRead = 0, txWrite = 0;

void enqueue(const char *message) {
  size_t length = strlen(message);
  if (length >= (txRead + 255 - txWrite) % 256) { connected = false; txRead = txWrite = 0; return; }
  while (*message) { tx[txWrite] = *message++; txWrite = (txWrite + 1) % 256; }
}
void stateMessage(const char *kind, uint32_t now, bool edge) {
  if (!connected) return;
  char message[128];
  snprintf(message, sizeof(message), "CC1 %s %s %lu %lu 0 %s\n", kind, nonce,
    (unsigned long)++sequence, (unsigned long)now,
    edge ? (stableDown ? "DOWN" : "UP") : (stableDown ? "1" : "0"));
  enqueue(message);
}
void hello(uint32_t now) {
  if (strncmp(line, "CC1 HELLO ", 10) != 0) return;
  const char *value = line + 10;
  size_t length = strlen(value); if (length < 1 || length > 40) return;
  for (size_t i = 0; i < length; ++i) {
    char c = value[i]; if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-')) return;
  }
  strcpy(nonce, value); sequence = 0; txRead = txWrite = 0; connected = true;
  rawDown = stableDown = digitalRead(CONTACT_PIN) == LOW;
  readyOpen = false; candidateAt = openAt = now; heartbeatAt = now;
  char message[96]; snprintf(message, sizeof(message), "CC1 READY %s 1 %lu\n", nonce, (unsigned long)now);
  enqueue(message); stateMessage("STATE", now, false);
}
void setup() { pinMode(CONTACT_PIN, INPUT_PULLUP); Serial.begin(9600); }
void loop() {
  uint32_t now = millis();
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n') { if (!discardLine) { line[lineLength] = 0; hello(now); } lineLength = 0; discardLine = false; }
    else if (c != '\r') { if ((uint8_t)c > 127 || lineLength >= 128) discardLine = true; else if (!discardLine) line[lineLength++] = c; }
  }
  if (now - pollAt >= 1) {
    pollAt = now; bool down = digitalRead(CONTACT_PIN) == LOW;
    if (down != rawDown) { rawDown = down; candidateAt = now; }
    if (rawDown != stableDown && now - candidateAt >= (rawDown ? 8UL : 15UL)) {
      stableDown = rawDown;
      if (!stableDown) openAt = now;
      // Send confirmed edges with confirmation timestamps, in monotonic wire order.
      if (readyOpen) stateMessage("EDGE", now, true);
    }
    if (!stableDown && !rawDown && now - openAt >= 100) readyOpen = true;
  }
  if (connected && now - heartbeatAt >= 500) { heartbeatAt = now; stateMessage("STATE", now, false); }
  // Drain only when the UART has space, so switch polling never waits for printing.
  while (txRead != txWrite && Serial.availableForWrite() > 0) { Serial.write(tx[txRead]); txRead = (txRead + 1) % 256; }
}
