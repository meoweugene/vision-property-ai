# Vision Property AI v1.0 – User Manual

Two parts: the **buyer site** (anyone, no login) and the **office panel** (agency staff). All data shown here is demo data.

## Buyer site

### 1. Find a home with filters (US13, US14)
Open `/listings`. Choose the language at the top right (TR, EN, DE); the site remembers it. Combine neighborhood,
type, rooms, build status and a price range, then press **Search**. Only listings with an active EİDS authorization
are ever shown.

![Listings](img/m01_listings.jpg)

### 2. Search in your own words (US15, US16a, US17)
Write what you are looking for in one sentence, for example *“Near the beach in Akbük, 2+1 with a pool, up to
95.000 EUR, for holidays”*, and press **Find homes**. The site shows what it understood; change any value and press
**Correct and search again**. The three best matches come with “why it fits” and trade-offs. Your name, phone number
and e-mail are replaced with `[NAME]`, `[PHONE]`, `[EMAIL]` before the text is analysed.

![Search in your own words](img/m02_match.jpg)

### 3. Request a viewing (US22, US29)
Open a listing, fill in name, e-mail or phone, in person or live video, a future date and time and the contact
language. The KVKK consent is required; WhatsApp/SMS updates are optional. After **Send request** the status is
*Pending* until a consultant confirms it.

![Viewing request](img/m03_viewing_form.jpg)

## Office panel

### 4. Log in (US01, US02)
Open `/login` and log in with your e-mail and password. Managers also see the **Staff** page to add consultants.

![Login](img/m05_login.jpg)

### 5. Dashboard and renewal alerts (US12)
The dashboard shows counts, the EİDS authorizations that end within 14 days and the number of pending viewing requests.

![Dashboard](img/m06_dashboard.jpg)

### 6. Register, authorize and publish a property (US03–US05, US08–US10)
Add the seller (**Sellers → + New seller**), then **Properties → + Register property**: the property gets a reference
code (V101 …) and starts as *Draft*. On the property page record the EİDS authorization (immovable no., verification
code, type, start and end date) and press **Publish property**. Without an active authorization publishing is refused.
Every price or status change needs a reason and becomes a new version; nothing is deleted. When an authorization ends,
the daily job pauses the listing automatically (US11).

![Property page](img/m07_property_published.jpg)

### 7. Confirm a viewing (US23)
**Viewings** lists the requests. Open one to see the buyer summary and the buyer's search profile, choose the time and
press **Confirm** (consultants only). A second confirmed viewing of the same consultant within 60 minutes is refused.
Confirmed viewings can be rescheduled.

![Viewing detail](img/m09_viewing_detail.jpg)

### 8. Consents and messages (US29)
On a seller's page record KVKK, İYS or voice-recording consent per channel, or a withdrawal (a new record; the history
is kept). A message is queued only when the latest İYS record for that channel is *given*; otherwise it is blocked and logged.

![Seller consents](img/m11_seller_consent.jpg)
