# webhook_luada_quiz

Minimal backend for creating Zendesk tickets from LUADA Shopify quiz data.

## 1) Local setup

1. Install dependencies:
   - `npm install`
2. Copy env template:
   - `copy .env.example .env` (Windows)
   - `cp .env.example .env` (macOS/Linux)
3. Fill `.env` values.
4. Run locally:
   - `npm start`
5. Health check:
   - `GET http://localhost:3000/health`

## 2) API endpoint

- `POST /api/create-ticket`
- Header: `x-api-key: <API_KEY>`
- Header: `Content-Type: application/json`

### Example payload

```json
{
  "anrede": "Herr",
  "vorname": "Max",
  "nachname": "Mustermann",
  "email": "max@example.com",
  "telefon": "+49 170 1234567",
  "zielperson": "Fuer mich",
  "alleinlebend": "Ja",
  "ueber55": "Ja",
  "gestuerzt": "Nein",
  "pflegegrad": "Nein",
  "watch": "Schwarz",
  "pageUrl": "https://luada.de/pages/quiz",
  "userAgent": "Mozilla/5.0"
}
```

### Success response

```json
{
  "ok": true,
  "ticketId": 12345,
  "ticketUrl": "https://your-subdomain.zendesk.com/api/v2/tickets/12345.json"
}
```

## 3) Railway deploy

1. Push this repo to GitHub.
2. In Railway: `New Project` -> `Deploy from GitHub` -> select this repo.
3. Add environment variables from `.env.example`.
4. Deploy.
5. Verify with:
   - `GET https://<railway-domain>/health`

## 4) Shopify frontend integration

Call this backend in your quiz submit flow:

```js
await fetch('https://<railway-domain>/api/create-ticket', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-api-key': '<API_KEY>'
  },
  body: JSON.stringify({
    anrede: state.answers.anrede,
    vorname: state.answers.vorname,
    nachname: state.answers.nachname,
    email: state.answers.email,
    telefon: state.answers.telefon,
    zielperson: state.answers.zielperson,
    alleinlebend: state.answers.alleinlebend,
    ueber55: state.answers.ueber55,
    gestuerzt: state.answers.gestuerzt,
    pflegegrad: state.answers.pflegegrad,
    watch: state.answers.watch,
    pageUrl: window.location.href,
    userAgent: navigator.userAgent
  })
});
```

## 5) Recommended next hardening

- Add an HMAC signature instead of static API key in frontend.
- Add basic request logging and replay-safe idempotency key.
- Optionally map quiz fields to Zendesk custom fields.
