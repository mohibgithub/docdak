# DocDak Backend 🚀

WhatsApp Document Organizer for Indian Chartered Accountants  
**Stack:** Node.js · Express · Supabase · Twilio · pdf-lib

---

## Quick Start (5 steps)

### Step 1 — Install dependencies
```bash
cd docdak-backend
npm install
```

### Step 2 — Setup environment variables
```bash
cp .env.example .env
# Open .env and fill in your values
```

### Step 3 — Setup Supabase database
1. Go to [supabase.com](https://supabase.com) → Create new project
2. Copy your **Project URL** and **API Keys** into `.env`
3. Go to **SQL Editor** → paste entire contents of `supabase/schema.sql` → Run
4. Go to **Storage** → Create bucket named `docdak-documents` → Set to **Public**

### Step 4 — Start the server
```bash
# Development (with auto-restart)
npm run dev

# Production
npm start
```

### Step 5 — Test it's working
```bash
curl http://localhost:3000/health
# → { "success": true, "message": "DocDak API is running 🚀" }
```

---

## Environment Variables

| Variable | Description | Required |
|---|---|---|
| `PORT` | Server port (default: 3000) | No |
| `SUPABASE_URL` | Your Supabase project URL | ✅ |
| `SUPABASE_ANON_KEY` | Supabase public anon key | ✅ |
| `SUPABASE_SERVICE_KEY` | Supabase service role key (bypasses RLS) | ✅ |
| `SUPABASE_STORAGE_BUCKET` | Storage bucket name | No |
| `JWT_SECRET` | Secret for signing JWT tokens (min 32 chars) | ✅ |
| `TWILIO_ACCOUNT_SID` | Twilio Account SID (for WhatsApp) | No |
| `TWILIO_AUTH_TOKEN` | Twilio Auth Token | No |
| `TWILIO_WHATSAPP_FROM` | Your Twilio WhatsApp number | No |
| `FRONTEND_URL` | Frontend URL for CORS | No |

---

## API Reference

### Auth
| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/signup` | Create new account |
| POST | `/api/auth/login` | Login, get JWT token |
| POST | `/api/auth/logout` | Logout |
| GET | `/api/auth/me` | Get current user |

**Login request:**
```json
POST /api/auth/login
{ "email": "arjun@sharma.com", "password": "password123" }
```
**Login response:**
```json
{ "success": true, "data": { "token": "eyJ...", "user": { "id": "...", "name": "Arjun" } } }
```

**Use token in all subsequent requests:**
```
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

---

### Clients
| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/clients` | Get all clients |
| GET | `/api/clients?search=ramesh` | Search clients |
| GET | `/api/clients?status=active` | Filter by status |
| POST | `/api/clients` | Add new client |
| GET | `/api/clients/:id` | Get client + their documents |
| PUT | `/api/clients/:id` | Update client |
| DELETE | `/api/clients/:id` | Delete client |

**Add client:**
```json
POST /api/clients
{
  "name": "Ramesh Shah & Co",
  "phone": "9825044312",
  "gstin": "24AABCS1429B1Z2",
  "email": "ramesh@example.com"
}
```

---

### Documents
| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/documents` | Get all documents |
| GET | `/api/documents?client_id=...&type=GST Invoice` | Filter documents |
| POST | `/api/documents/upload` | Upload file (multipart/form-data) |
| GET | `/api/documents/:id` | Get single document |
| DELETE | `/api/documents/:id` | Delete document |

**Upload file:**
```bash
curl -X POST http://localhost:3000/api/documents/upload \
  -H "Authorization: Bearer TOKEN" \
  -F "file=@invoice.jpg" \
  -F "client_id=CLIENT_UUID" \
  -F "doc_type=GST Invoice"
```

---

### Scan & OCR
| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/scan/ocr` | Upload image → get extracted text |
| POST | `/api/scan/convert` | Raw text → clean formatted bill |
| POST | `/api/scan/save-pdf` | Clean bill → PDF → Supabase Storage |

**OCR flow:**
```bash
# Step 1: OCR
POST /api/scan/ocr  (multipart, field: "file")
→ { "raw_text": "Ramesh\n5 cement bag 250..." }

# Step 2: Convert
POST /api/scan/convert
{ "raw_text": "Ramesh\n5 cement bag 250..." }
→ { "clean_bill": "PURCHASE BILL\n━━━━━...", "meta": { "total": 1700 } }

# Step 3: Save PDF
POST /api/scan/save-pdf
{ "clean_bill": "...", "client_id": "UUID", "bill_no": "AUTO-1234" }
→ { "pdf_url": "https://supabase.co/storage/..." }
```

---

### WhatsApp
| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/whatsapp/webhook` | Twilio webhook (public) |
| POST | `/api/whatsapp/send-reminder` | Send reminder to client |
| POST | `/api/whatsapp/send-welcome` | Send welcome message |

**Send reminder:**
```json
POST /api/whatsapp/send-reminder
{
  "client_id": "CLIENT_UUID",
  "pending_docs": ["GST Invoices for May", "Bank Statement", "PAN Card copy"]
}
```

---

### Dashboard
| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/dashboard/stats` | Summary stats |
| GET | `/api/dashboard/activity` | Recent activity log |

---

## Project Structure

```
docdak-backend/
├── index.js                 ← Entry point, Express app
├── package.json
├── .env.example             ← Copy to .env
├── routes/
│   ├── auth.js              ← Signup, Login, Logout
│   ├── clients.js           ← Client CRUD
│   ├── documents.js         ← Document upload, CRUD
│   ├── scan.js              ← OCR, convert, PDF
│   ├── whatsapp.js          ← Webhook, reminders
│   └── dashboard.js         ← Stats
├── middleware/
│   ├── auth.js              ← JWT verification
│   └── upload.js            ← Multer file handling
├── utils/
│   ├── supabase.js          ← Supabase client
│   ├── ocr.js               ← Mock/real Google Vision
│   ├── pdf.js               ← pdf-lib PDF generation
│   └── whatsapp.js          ← Mock/real Twilio
└── supabase/
    └── schema.sql           ← Run in Supabase SQL Editor
```

---

## Connect Frontend to Backend

In your `DocDak_Fixed.html`, add at the top of the `<script>` tag:

```javascript
const API_BASE = 'http://localhost:3000/api';
let AUTH_TOKEN = localStorage.getItem('docdak_token');

async function apiPost(endpoint, data) {
  const res = await fetch(API_BASE + endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + AUTH_TOKEN },
    body: JSON.stringify(data),
  });
  return res.json();
}

async function apiGet(endpoint) {
  const res = await fetch(API_BASE + endpoint, {
    headers: { 'Authorization': 'Bearer ' + AUTH_TOKEN },
  });
  return res.json();
}
```

Then replace `doLogin()` with:
```javascript
async function doLogin() {
  const result = await apiPost('/auth/login', { email, password });
  if (result.success) {
    AUTH_TOKEN = result.data.token;
    localStorage.setItem('docdak_token', AUTH_TOKEN);
    goPage('dashboard');
  }
}
```

---

## Deploying to Production

### Option 1: Railway (easiest, free tier)
1. Push code to GitHub
2. Go to [railway.app](https://railway.app) → New Project → Deploy from GitHub
3. Add environment variables in Railway dashboard
4. Done! Railway auto-deploys on every push

### Option 2: Render
1. Push to GitHub
2. Go to [render.com](https://render.com) → New Web Service
3. Set build command: `npm install`
4. Set start command: `npm start`
5. Add env variables

### Option 3: VPS (DigitalOcean, AWS EC2)
```bash
git clone your-repo
cd docdak-backend
npm install
cp .env.example .env
# edit .env
npm install -g pm2
pm2 start index.js --name docdak-api
pm2 save
```

---

## Switching from Mock to Real APIs

### Real Google Vision OCR
```bash
npm install @google-cloud/vision
```
In `utils/ocr.js`, comment out mock and uncomment real implementation.

### Real Twilio WhatsApp
In `utils/whatsapp.js`, comment out mock and uncomment real implementation.  
Set Twilio webhook URL in Twilio Console → Messaging → WhatsApp Sandbox → set to:  
`https://your-domain.com/api/whatsapp/webhook`

---

Made with ❤️ for Ahmedabad CAs — DocDak 2026
