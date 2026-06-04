# SubStride

Beta prototype for SubStride Lab: one or two pods clipped to the laces, wired to a
thin 16-zone pressure liner under the insole. The pods log to SD during a run and
the phone app syncs the logs afterward and computes load and gait numbers.

Layout:

- `firmware/` - PlatformIO firmware for the XIAO ESP32S3 pod
- `analytics/` - TypeScript scoring, `.sslog` decoding, simulator
- `mobile-app/` - Expo app (dev build, iOS first)
- `supabase/` - auth, run storage, and the `explain-run` edge function
- `sample-data/` - simulator sessions
- `docs/assets/` - insole diagrams
- `legal/` - privacy policy and terms

## Running it

```bash
npm install
npm test
npm run generate:sample-data
npm run validate:sample-data
```

Firmware: `cd firmware && pio run`

App: `cd mobile-app && npm run ios`. BLE needs a dev build; Expo Go won't work.

Cloud setup lives under `supabase/`; apply the migrations and deploy the
`explain-run` function. The OpenAI key lives in the edge function's secrets, not
in the app.

## What it doesn't claim

The numbers are relative load/gait indicators for beta testing. No diagnosis, no
medical-grade accuracy, no injury prevention. Scores come from deterministic code;
the AI step only explains numbers that were already computed.

## Development note

AI coding tools were used only for minor UI work. The firmware, analytics,
Supabase schema and tests were written by hand.
