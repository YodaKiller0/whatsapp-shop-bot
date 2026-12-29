# WhatsApp shop bot

An AI assistant that answers a shop's WhatsApp customers in English, Sinhala, Tamil or Singlish. It sends product photos, takes orders, and calls the owner when it isn't sure.

One server runs **all** your shops. A new customer for you is a new row in the database, not new code.

| Page | Who uses it | What for |
|---|---|---|
| `/demo/...` | People you're selling to | A chat they can try, no WhatsApp needed |
| `/shop` | The shop owner | Chats, orders, products, shop info, bill |
| `/admin` | Only you | Add shops, real cost per shop, prices, bills |

Do the steps in order. Step 1 is enough to start showing people the demo.

---

## Step 1: Run it on your laptop (15 minutes)

1. Install [Node.js](https://nodejs.org) (the LTS version).
2. Get an AI key: [platform.claude.com](https://platform.claude.com) → API keys. Add a few dollars of credit, and **set a monthly spending limit** there, so a mistake can never cost you much.
3. Open a terminal in this folder:

   ```
   npm install
   cp .env.example .env
   ```

4. Open `.env`. Paste your key after `ANTHROPIC_API_KEY=` and **delete the line `NODE_ENV=production`** (that line is only for the online version).
5. `npm start`, then open the addresses it prints. Two made-up shops are already there to play with.

*What's happening:* on your laptop the bot uses a small built-in database in the `data` folder, so there's nothing else to set up. Delete `data` to start fresh.

## Step 2: The online database (10 minutes)

1. On [supabase.com](https://supabase.com), make a new project. Pick the region **Southeast Asia (Singapore)**.
2. Make a database password with **only letters and numbers**, and save it somewhere safe. (Signs like `#`, `&` or `?` break the address below.)
3. Click **Connect** at the top → **Session pooler**, and copy the address. It looks like `postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-...pooler.supabase.com:5432/postgres`. Put your password where it says, without the square brackets. This is your `DATABASE_URL`.

Use the *Session pooler* one, not *Direct connection*: the direct one only works on newer (IPv6) networks. The bot makes its own tables the first time it starts.

The free plan pauses a project that hardly gets any use for a week. Once a shop is paying you, move to the paid plan: it also makes backups.

## Step 3: Put it online (20 minutes)

1. On GitHub, make a new **private** repository called `whatsapp-shop-bot`, completely empty (no README). Then, in this folder:

   ```
   git init -b main
   git add .
   git status
   ```

   Look at the list. `.env` must **not** be in it. (`.env.example` is fine.) Then:

   ```
   git commit -m "First version"
   git remote add origin https://github.com/YOUR-NAME/whatsapp-shop-bot.git
   git push -u origin main
   ```

2. Make your `APP_SECRET`:

   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

3. On [railway.com](https://railway.com): **New Project** → **GitHub repo** → pick the repository → **Add variables**. Add these, then **Deploy**:

   ```
   NODE_ENV=production
   ANTHROPIC_API_KEY=your second key, just for the online bot
   APP_SECRET=the long text from point 2
   ADMIN_PASSWORD=12 characters or more
   DATABASE_URL=the address from step 2
   VERIFY_TOKEN=any word you make up, 8 characters or more
   BRAND_NAME=your business name
   ```

4. In the service's **Settings**, set the region to **Southeast Asia (Singapore)**, the same place as the database. If they're on different continents, every answer is slower.
5. **Settings → Networking → Generate Domain**, then **Redeploy** once, so the bot learns its own address.
6. Open the address and log in as `admin` with your `ADMIN_PASSWORD`. Click **add two demo shops** to get online demo links you can send to people.

If something is missing, the bot refuses to start and the log says exactly what.

To update it later: `git add .`, `git commit -m "what changed"`, `git push`. Railway sees the push and restarts the bot by itself.

Keep it at **one replica** (Railway's normal setting). The bot remembers who it's about to answer in memory, so two copies could answer twice.

## Step 4: Connect a shop's WhatsApp (about 1 hour, plus waiting for Meta)

Do this with the owner. Everything must be made in **the shop's** name with **their** Facebook account, so the number is theirs if you ever part ways.

**First agree on the number:**

- **A new SIM for the bot (easiest).** Their normal WhatsApp stays as it is. They put the new number on their page, bill and shop window.
- **Move their existing number.** You first have to delete its account in the WhatsApp app, so **the old chats are lost** and the app stops working with that number. They answer from the `/shop` page instead. Tell them this clearly, and back up the chats, before you do it.
- Using one number in the phone app *and* the bot together is called "coexistence". Meta only lets approved partners set that up, so it's something for later. The bot already supports it: when the owner answers from their phone, the bot goes quiet in that chat.

**Then, at [developers.facebook.com](https://developers.facebook.com)**, logged in as the shop (Meta moves its buttons around, so names can differ a little):

1. **Create App** → use case **Connect with customers through WhatsApp** → choose or create the shop's business portfolio → **Create app**.
2. **Start using the API** → **API Setup** → **Create a WhatsApp Business account**. Copy its **account ID**.
3. In WhatsApp Manager → Phone numbers, add the shop's real number and verify it with the SMS code. Copy the **Phone Number ID** (a long number, not the phone number).
4. App settings → Basic: copy the **App secret**.
5. A token that doesn't expire: Business settings → **System users** → **Add** → **Assign assets**: your app (**Manage app**) and the WhatsApp account (**Manage WhatsApp Business accounts**) → **Generate token** with `whatsapp_business_messaging` and `whatsapp_business_management`. The token on the API Setup page is only for testing, so don't use that one.
6. In your `/admin`: **Add shop** → click the shop → **WhatsApp**. Paste the four things you copied and save. The two addresses you need next are at the bottom of the same page.
7. Back at Meta, App settings → Basic: paste the **privacy page** address. Then WhatsApp → **Configuration**: paste the **webhook** address, and your `VERIFY_TOKEN` as the verify token. Subscribe to the field **messages** (and **smb_message_echoes** if you ever use coexistence).
8. Add a payment card to the WhatsApp account (theirs, or yours if your price includes WhatsApp's fees), and publish the app so it's **Live**.
9. In `/admin` → **WhatsApp** → **Switch the number on**. Make up a 6-digit PIN and give it to the owner in writing. *Why here and not at Meta:* Meta only lets you switch a number on from code. The same button also tells Meta to send this shop's messages to your bot.

Send "hi" from your own phone. It should answer in a few seconds.

## Step 5: Teach it about the shop (1 to 3 hours)

In `/admin`, click the shop → **Open dashboard**.

- **Shop**: hours, delivery prices, payment, and the 10 questions customers always ask. The bot never guesses, so the more you write here, the less it bothers the owner.
- **Products**: paste the list from Excel, then add photos to the 20 best sellers.
- Then ask it 20 real questions, in Singlish too. Also try: a product they don't have, a discount, a complaint, "are you a robot?".

When the owner replies in a chat, the bot waits 10 minutes so they don't both talk at once. If the customer writes and the owner doesn't answer in that time, the bot takes over again. Change the time under **Shop**. **Take over** keeps the bot out of a chat until the owner presses **Give to bot**.

Show the owner three things: the **Bot is on** switch, the red chats (someone needs you), and new orders (please confirm).

## Step 6: WhatsApp alerts for the owner (optional, but owners love it)

Without this, owners only see alerts while the `/shop` page is open.

For each shop, in WhatsApp Manager → Message templates, create one called `owner_alert`, category **Utility**, language **English**, with this text:

```
Your shop assistant needs you. Customer: {{1}}. Reason: {{2}}. Please open your dashboard.
```

When Meta approves it, set `OWNER_ALERT_TEMPLATE=owner_alert` in Railway, and the owner's phone number in `/admin`.

## Step 7: Voice messages (optional)

Without this, the bot asks people who send a voice message to type instead. Claude can't listen to sound, so another company, ElevenLabs, turns the recording into text first.

1. Make an account at [elevenlabs.io](https://elevenlabs.io) and an API key that may only use **Speech to Text**. The price was $0.20 per hour of recordings in December 2026.
2. Put it in `.env` as `ELEVENLABS_API_KEY=` and try some real recordings:

   ```
   npm run voice -- recording.ogg
   ```

3. Happy with it? Add the same variable in Railway.

**Test it before you promise it to a shop.** In a small independent test ([sinhala-voice-bench](https://github.com/chamidu044/sinhala-voice-bench), December 2026) this service got between 1 in 9 and 1 in 6 words wrong in Sinhala, and at least 1 in 3 when Sinhala and English were mixed. The other companies in that test did worse on mixed speech. That's why the bot is told to check odd words, and why it can't save an order with a phone number it only *heard*: it has to write the details back first.

## Every month

1. In `/admin`, pick the month → click the shop → **Bill to send** → **Copy** → send it.
2. Check **You keep**. If a shop uses much more than you planned, the page says what the right price would be.
3. Update "Rupees for 1 dollar" under **Costs and margin**.

---

## How the price works

```
running cost = AI tokens + WhatsApp messages + a share of the server
price        = (running cost + safety buffer + your time) / (1 - profit margin)
```

After every AI call, the AI company reports how many tokens it used. The bot saves that per shop, so it's a real meter, like an electricity meter, not a guess. The same goes for messages, where Meta reports which ones it charged for. The formula is in `src/pricing.js`.

What makes one shop use more tokens than another:

- **More products.** The AI reads the product list again for every message. (After the first message in a chat, that part is "cached" and costs about a tenth.)
- **Longer chats.** It reads the earlier messages too, up to 20.
- **Sinhala and Tamil letters.** The same sentence takes more tokens than in English.

## How the code works

Follow one message through these files:

| File | Job |
|---|---|
| `src/routes/webhook.js` | Meta knocks here. Checks the signature, finds the shop |
| `src/bot.js` | Saves the message, waits 3.5 seconds for more, decides if the bot may answer |
| `src/ai.js` | Instructions and tools for the AI. **Change how the bot talks here** |
| `src/price-check.js` | Stops prices that aren't real |
| `src/search.js` | Finds products in a long list, also with typing mistakes |
| `src/voice.js` | Turns voice messages into text |
| `src/trace.js` | The diary: what the AI did for each answer |
| `src/whatsapp.js` | Sends texts and photos |
| `src/usage.js`, `src/pricing.js` | The meter and the prices |
| `src/routes/shop.js`, `admin.js` | What the pages can do |
| `public/style.css` | How everything looks. All colours are at the top, for light and dark |
| `schema.sql` | All tables, with comments |

Ideas worth understanding, because clients will ask:

- **Price check.** Every amount in a reply must come from the product list, the shop's information, a person at the shop, or a total our own code worked out. Otherwise the customer never sees it: the AI gets one more try, and then the owner is called. It can't catch everything, such as a real price put next to the wrong product in the middle of a sentence.
- **Tool use.** The AI can't touch the database. It can only *ask* for `save_order`, and our code checks the product, the stock and the price. That's why nobody can talk it into selling a phone for Rs 1.
- **Webhook signature.** Anyone can find your address, so every message must carry a signature only Meta can make.
- **Multi-tenant.** Every query says `shop_id = ...`, so shops never see each other's data. If you write a new query, never forget it.

## How to know if the bot is any good

There are two kinds of tests, and you need both:

| | `npm test` | `npm run evals` |
|---|---|---|
| Question it answers | Does the **code** work? | Are the **answers** good? |
| AI | A pretend one | The real one |
| Costs | Nothing | A few cents |
| Run it | After every change | After changing the instructions, the tools or the AI model, and before you `git push` |

The evals ask 30 customer questions from `evals/questions.js` in a made-up clothing shop. Code checks the facts (the right price, the right tool, the right letters). Then a stronger AI marks the answer against a sentence that says what a good answer does. At the end you see the score, what you fixed and **what you broke**, and a page with every answer: `evals/results/latest.html`.

- `npm run evals -- 5 12` asks only questions 5 and 12. `npm run evals -- --times 3` asks everything three times, because an AI doesn't always answer the same.
- The marker makes mistakes too. Read the failed answers yourself before you change anything.
- A real customer got a bad answer? Add their question to `evals/questions.js`, watch it fail, then fix the bot.

**Why did it say that?** Open the chat from your admin panel (**Open dashboard**), then the three dots → **What the AI did**. It shows every search, total and refused step behind each answer. Shop owners don't have this button.

## Rules to follow

- **WhatsApp:** customer service bots are allowed, general "ask me anything" bots are not. Ours only talks about the shop. Keep it that way.
- **Honesty:** the bot says it's an AI. Don't remove that.
- **Privacy:** you're holding people's names, numbers and addresses. Sri Lanka's data protection law (PDPA) applies. Chats are wiped after 180 days (`RETENTION_DAYS`), and the owner can delete any chat. Orders stay until you delete the shop.
- **Keys:** never send a token or password in a chat or a screenshot. If one leaks, make a new one straight away.

## What it can't do (tell clients before they ask)

- Listen to voice messages, unless you did step 7. It asks the customer to type and tells the owner.
- Take payments. It tells customers how to pay, and the owner checks the money.
- Send promotions to many people. That needs approved templates and costs far more per message.
- Write first, or reply later than 24 hours after the customer's last message. That's WhatsApp's rule.

## If something is wrong

| You see | Try this |
|---|---|
| Bot is silent, chat doesn't show in `/shop` | Webhook address, verify token, the **messages** field, app is Live, and all three ticks under **Switch the number on** |
| Log says 401 on `/webhook` | Wrong App secret for that shop |
| Chat shows, reply says NOT SENT | Press **Test the saved keys**. Usually an expired token or no payment card |
| "The AI had a technical problem" | No credit left at Claude, or a wrong `ANTHROPIC_API_KEY` |
| Voice messages still get "I can't listen" | The log says why: a wrong `ELEVENLABS_API_KEY`, no credit there, or a recording over 3 MB |
| "The bot wrote a price it can't be sure of" | Look at **What the AI did**. Often a price is missing in **Products** or **Shop** |
| All keys stopped working at once | `APP_SECRET` was changed. Put the old one back, or type the keys in again |
