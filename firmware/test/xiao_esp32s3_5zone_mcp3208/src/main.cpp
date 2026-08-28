#include <Arduino.h>
#include <SPI.h>

// SubStride quick bring-up firmware for:
// XIAO ESP32S3 + CD74HC4067 mux + MCP3208 ADC.
//
// Wiring assumed by this test:
//   mux S0..S3 -> XIAO D0..D3
//   mux COM/SIG -> ADC node
//   MCP3208 CH0 -> ADC node
//   MCP3208 CS/SHDN -> XIAO D6
//   MCP3208 CLK/DOUT/DIN -> XIAO D8/D9/D10
//   47k pull-up from ADC node to 3.3V

static constexpr int MUX_S0 = D0;
static constexpr int MUX_S1 = D1;
static constexpr int MUX_S2 = D2;
static constexpr int MUX_S3 = D3;

static constexpr int ADC_CS = D6;

static constexpr int SPI_SCK = D8;
static constexpr int SPI_MISO = D9;
static constexpr int SPI_MOSI = D10;

static constexpr uint8_t kMuxChannelsToRead = 2;
static constexpr uint16_t kMuxSettleUs = 300;
static constexpr uint32_t kFrameDelayMs = 50;

static uint8_t groupStartZone = 1;
static bool headerRequested = true;
static bool debugRequested = false;

struct McpSample {
  uint8_t command1;
  uint8_t command2;
  uint8_t highByte;
  uint8_t lowByte;
  uint16_t value;
};

static McpSample transferMCP3208(uint8_t channel) {
  McpSample sample{};
  if (channel > 7) return sample;

  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
  digitalWrite(ADC_CS, LOW);

  sample.command1 = 0b00000110 | ((channel & 0x04) >> 2);
  sample.command2 = (channel & 0x03) << 6;

  SPI.transfer(sample.command1);
  sample.highByte = SPI.transfer(sample.command2);
  sample.lowByte = SPI.transfer(0x00);

  digitalWrite(ADC_CS, HIGH);
  SPI.endTransaction();

  sample.value = (static_cast<uint16_t>(sample.highByte & 0x0F) << 8) | sample.lowByte;
  return sample;
}

static uint16_t readMCP3208(uint8_t channel) {
  return transferMCP3208(channel).value;
}

static void setMuxChannel(uint8_t channel) {
  digitalWrite(MUX_S0, (channel & 0x01) ? HIGH : LOW);
  digitalWrite(MUX_S1, (channel & 0x02) ? HIGH : LOW);
  digitalWrite(MUX_S2, (channel & 0x04) ? HIGH : LOW);
  digitalWrite(MUX_S3, (channel & 0x08) ? HIGH : LOW);
}

static void printHeader() {
  Serial.println();
  Serial.println("# SubStride XIAO ESP32S3 2-zone mux/ADC test");
  Serial.println("# Wiring: zones -> mux C0-C1, bottom copper -> GND");
  Serial.println("# Serial commands: 1=Z1-Z2, 2=Z3-Z4, 3=Z5-Z6, 4=Z16 on C0, d=debug ADC SPI");
  Serial.print("# Active group starts at actual Z");
  Serial.println(groupStartZone);
  Serial.print("time_ms");
  for (uint8_t i = 0; i < kMuxChannelsToRead; i++) {
    Serial.print(',');
    if (groupStartZone == 16 && i > 0) {
      Serial.print("unused_c");
      Serial.print(i);
    } else {
      Serial.print('z');
      Serial.print(groupStartZone + i);
    }
  }
  Serial.println(",total");
  headerRequested = false;
}

static void handleSerialCommands() {
  while (Serial.available() > 0) {
    const char c = static_cast<char>(Serial.read());
    if (c == '1') {
      groupStartZone = 1;
      headerRequested = true;
    } else if (c == '2') {
      groupStartZone = 6;
      headerRequested = true;
    } else if (c == '3') {
      groupStartZone = 11;
      headerRequested = true;
    } else if (c == '4') {
      groupStartZone = 16;
      headerRequested = true;
    } else if (c == 'h' || c == 'H' || c == '?') {
      headerRequested = true;
    } else if (c == 'd' || c == 'D') {
      debugRequested = true;
    }
  }
}

static void printDebugDump() {
  Serial.println();
  Serial.println("# DEBUG MCP3208 SPI");
  Serial.print("# pins mux=");
  Serial.print(MUX_S0);
  Serial.print(',');
  Serial.print(MUX_S1);
  Serial.print(',');
  Serial.print(MUX_S2);
  Serial.print(',');
  Serial.print(MUX_S3);
  Serial.print(" adc_cs=");
  Serial.print(ADC_CS);
  Serial.print(" sck=");
  Serial.print(SPI_SCK);
  Serial.print(" miso=");
  Serial.print(SPI_MISO);
  Serial.print(" mosi=");
  Serial.println(SPI_MOSI);
  Serial.print("# idle levels cs=");
  Serial.print(digitalRead(ADC_CS));
  Serial.print(" miso=");
  Serial.println(digitalRead(SPI_MISO));
  Serial.println("# adc_ch,cmd1_hex,cmd2_hex,high_hex,low_hex,value");

  for (uint8_t channel = 0; channel < 8; channel++) {
    const McpSample sample = transferMCP3208(channel);
    Serial.print(channel);
    Serial.print(",0x");
    if (sample.command1 < 16) Serial.print('0');
    Serial.print(sample.command1, HEX);
    Serial.print(",0x");
    if (sample.command2 < 16) Serial.print('0');
    Serial.print(sample.command2, HEX);
    Serial.print(",0x");
    if (sample.highByte < 16) Serial.print('0');
    Serial.print(sample.highByte, HEX);
    Serial.print(",0x");
    if (sample.lowByte < 16) Serial.print('0');
    Serial.print(sample.lowByte, HEX);
    Serial.print(',');
    Serial.println(sample.value);
  }
  Serial.println("# Expected quick checks:");
  Serial.println("# - CH0 tied to 3.3V should read near 4095.");
  Serial.println("# - CH0 tied to GND should read near 0.");
  Serial.println("# - If all high/low bytes are 0x00, check MCP3208 VDD/VREF/AGND/DGND/CS/CLK/DOUT wiring.");
}

void setup() {
  Serial.begin(115200);
  delay(2000);

  pinMode(MUX_S0, OUTPUT);
  pinMode(MUX_S1, OUTPUT);
  pinMode(MUX_S2, OUTPUT);
  pinMode(MUX_S3, OUTPUT);

  pinMode(ADC_CS, OUTPUT);
  digitalWrite(ADC_CS, HIGH);

  SPI.begin(SPI_SCK, SPI_MISO, SPI_MOSI, ADC_CS);
}

void loop() {
  handleSerialCommands();
  if (headerRequested) printHeader();
  if (debugRequested) {
    printDebugDump();
    debugRequested = false;
  }

  uint16_t values[kMuxChannelsToRead] = {};
  uint32_t total = 0;

  for (uint8_t channel = 0; channel < kMuxChannelsToRead; channel++) {
    setMuxChannel(channel);
    delayMicroseconds(kMuxSettleUs);
    values[channel] = readMCP3208(0);
    total += values[channel];
  }

  Serial.print(millis());
  for (uint8_t i = 0; i < kMuxChannelsToRead; i++) {
    Serial.print(',');
    Serial.print(values[i]);
  }
  Serial.print(',');
  Serial.println(total);

  delay(kFrameDelayMs);
}
