require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const axios = require('axios');
const rateLimit = require('express-rate-limit');

const app = express();

const REQUIRED_ENV = [
  'API_KEY',
  'ZENDESK_SUBDOMAIN',
  'ZENDESK_EMAIL',
  'ZENDESK_API_TOKEN'
];

const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
if (missing.length) {
  console.warn('[startup] Missing env vars:', missing.join(', '));
}

const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const PORT = Number(process.env.PORT || 3000);

const allowedOrigins = ALLOWED_ORIGIN.split(',').map((item) => item.trim()).filter(Boolean);

function isOriginAllowed(origin) {
  if (!origin) return true;
  if (!allowedOrigins.length) return true;
  if (allowedOrigins.includes('*')) return true;
  return allowedOrigins.includes(origin);
}

app.use(helmet());
app.use(express.json({ limit: '1mb' }));

app.use(
  cors({
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    methods: ['POST', 'GET', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'x-api-key']
  })
);

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false
});

app.use(limiter);

// Must respond to OPTIONS before auth middleware so browser preflight works.
app.options('*', (req, res) => {
  res.sendStatus(204);
});

function requireApiKey(req, res, next) {
  if (!process.env.API_KEY) {
    return next();
  }
  const incoming = req.header('x-api-key');
  if (!incoming || incoming !== process.env.API_KEY) {
    return res.status(401).json({ ok: false, error: 'unauthorized' });
  }
  next();
}

function safeValue(value) {
  if (value === null || value === undefined) return '-';
  const out = String(value).trim();
  return out || '-';
}

function normalizePhone(phone) {
  return String(phone || '').replace(/\s+/g, ' ').trim();
}

function isValidEmail(email) {
  return /^\S+@\S+\.\S+$/.test(String(email || '').trim());
}

function buildTicketBody(payload) {
  return [
    'Neue Quiz-Anfrage aus Shopify',
    '',
    'Kontakt:',
    'Name: ' + safeValue(payload.fullName),
    'E-Mail: ' + safeValue(payload.email),
    'Telefon: ' + safeValue(payload.telefon),
    '',
    'Quiz-Angaben:',
    '- Zielperson: ' + safeValue(payload.zielperson),
    '- Alleinlebend: ' + safeValue(payload.alleinlebend),
    '- 55+: ' + safeValue(payload.ueber55),
    '- Sturz: ' + safeValue(payload.gestuerzt),
    '- Pflegegrad: ' + safeValue(payload.pflegegrad),
    '- Gehaeusefarbe: ' + safeValue(payload.watch),
    '',
    'Technische Infos:',
    '- Quelle: quiz',
    '- Seiten-URL: ' + safeValue(payload.pageUrl),
    '- User-Agent: ' + safeValue(payload.userAgent)
  ].join('\n');
}

async function createZendeskTicket(input) {
  const subject = 'Quiz-Testplatz Anfrage - ' + input.fullName;
  const body = buildTicketBody(input);

  const ticket = {
    subject,
    comment: { body },
    requester: {
      name: input.fullName,
      email: input.email
    },
    priority: input.gestuerzt === 'Ja' ? 'high' : 'normal',
    tags: [
      'quiz_lead',
      'shopify_quiz',
      input.watch ? ('farbe_' + String(input.watch).toLowerCase().replace(/[^a-z0-9]+/g, '_')) : 'farbe_unbekannt'
    ]
  };

  if (process.env.DEFAULT_TICKET_GROUP_ID) {
    ticket.group_id = Number(process.env.DEFAULT_TICKET_GROUP_ID);
  }

  if (process.env.DEFAULT_TICKET_FORM_ID) {
    ticket.ticket_form_id = Number(process.env.DEFAULT_TICKET_FORM_ID);
  }

  const auth = Buffer.from(
    process.env.ZENDESK_EMAIL + '/token:' + process.env.ZENDESK_API_TOKEN
  ).toString('base64');

  const url = 'https://' + process.env.ZENDESK_SUBDOMAIN + '.zendesk.com/api/v2/tickets.json';

  const response = await axios.post(
    url,
    { ticket },
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Basic ' + auth
      },
      timeout: 15000
    }
  );

  return response.data.ticket;
}

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

app.post('/api/create-ticket', requireApiKey, async (req, res) => {
  try {
    const body = req.body || {};

    const anrede = String(body.anrede || '').trim();
    const vorname = String(body.vorname || '').trim();
    const nachname = String(body.nachname || '').trim();
    const email = String(body.email || '').trim();
    const telefon = normalizePhone(body.telefon || '');

    const errors = [];

    if (!vorname) errors.push({ field: 'vorname', message: 'vorname is required' });
    if (!nachname) errors.push({ field: 'nachname', message: 'nachname is required' });
    if (!telefon) errors.push({ field: 'telefon', message: 'telefon is required' });
    if (!email || !isValidEmail(email)) {
      errors.push({ field: 'email', message: 'valid email is required' });
    }

    if (errors.length) {
      return res.status(400).json({ ok: false, error: 'validation_failed', details: errors });
    }

    const fullName = [anrede, vorname, nachname].filter(Boolean).join(' ').trim();

    const input = {
      fullName,
      anrede,
      vorname,
      nachname,
      email,
      telefon,
      zielperson: body.zielperson,
      alleinlebend: body.alleinlebend,
      ueber55: body.ueber55,
      gestuerzt: body.gestuerzt,
      pflegegrad: body.pflegegrad,
      watch: body.watch,
      pageUrl: body.pageUrl,
      userAgent: body.userAgent
    };

    const ticket = await createZendeskTicket(input);

    return res.status(201).json({
      ok: true,
      ticketId: ticket.id,
      ticketUrl: ticket.url
    });
  } catch (error) {
    const status = error.response ? error.response.status : 500;
    const detail = error.response ? error.response.data : error.message;

    return res.status(status).json({
      ok: false,
      error: 'zendesk_create_failed',
      detail
    });
  }
});

app.listen(PORT, () => {
  console.log('[startup] webhook_luada_quiz listening on port', PORT);
});
