// Sends text over Bluetooth as a Nordic UART service. Board package 4 came with a new Bluetooth library, so there are two versions of the same three functions.
#pragma once
#include <Arduino.h>

const char *const BLE_NAME = "FlexNav handle";
const int BLE_MTU = 185;  // a whole line fits in one packet

#if ESP_ARDUINO_VERSION_MAJOR >= 4
#include <BLE.h>

BLEStream uart;  // advertises again by itself after a disconnect

inline void bleBegin() {
  BLE.begin(BLE_NAME);
  BLE.setMTU(BLE_MTU);
  uart.begin(BLE_NAME);
}
inline bool bleConnected() { return uart.isConnected(); }
inline void bleSend(const char *s, int n) { uart.write((const uint8_t *)s, n); }

#else
#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>

BLECharacteristic *uartTx = nullptr;
volatile bool uartOn = false;

struct UartEvents : BLEServerCallbacks {
  void onConnect(BLEServer *) override { uartOn = true; }
  void onDisconnect(BLEServer *s) override { uartOn = false; s->startAdvertising(); }
};

inline void bleBegin() {
  const char *service = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
  BLEDevice::init(BLE_NAME);
  BLEDevice::setMTU(BLE_MTU);
  BLEServer *server = BLEDevice::createServer();
  server->setCallbacks(new UartEvents());
  BLEService *s = server->createService(service);
  uartTx = s->createCharacteristic("6e400003-b5a3-f393-e0a9-e50e24dcca9e", BLECharacteristic::PROPERTY_NOTIFY);
  uartTx->addDescriptor(new BLE2902());
  s->start();
  BLEDevice::getAdvertising()->addServiceUUID(service);
  BLEDevice::startAdvertising();
}
inline bool bleConnected() { return uartOn; }
inline void bleSend(const char *s, int n) { uartTx->setValue((uint8_t *)s, n); uartTx->notify(); }
#endif
