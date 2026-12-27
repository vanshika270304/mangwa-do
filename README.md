# Mangwa Do

**One phone call gets the groceries home.**

Live: https://mangwa-do.vercel.app (judges: use the full link in our submission, it carries the demo code)

Demo video: https://mangwa-do.vercel.app/demo.mp4

## The problem

"Beta, kitchen ka saman mangwana hai." (I need things for the kitchen.)

Many Indian mothers know exactly what the kitchen needs, but don't know how to order it on an app. So they call their child, who is at work.

For the child, paying takes about 10 seconds. The rest takes a whole break: calling back, searching, choosing a brand and size, and calling again to check. So the order keeps waiting. Mangwa Do does everything before the payment. Shopping apps and chat assistants both expect her to read, type and choose on a screen. She already knows how to do one thing perfectly: talk on the phone.

## The solution

1. **She talks.** A voice agent takes her list on a normal phone call, in Hindi and in her own words. It asks only what matters.
2. **The agent shops.** It searches Zepto live, picks the cheapest product rated 4 or more in the size she asked for, fills a real cart and reads it back with the total. She can change anything.
3. **Her child pays.** After she says yes, the list reaches the child on Telegram, with each product, rating, price and the full bill. They open it and pay on Zepto.

Nothing is ordered until the child pays.

![Mummy's list on her child's phone, then Zepto's own payment page](docs/journey.jpg)

## Why this is an AI agent, not a chatbot

On one call, with nobody guiding it, the agent decides and acts:

| It decides | It does |
| --- | --- |
| What she means: "blue Lays" is Lay's Magic Masala | Turns home words into a shopping search |
| What to ask: size for oil or sugar, nothing for potatoes | Keeps the call short |
| Which product: size first, then rating of 4 or more, then price | Searches Zepto live and compares |
| How many packs: 2 kg of potatoes is two 1 kg packs | Fills a real cart and gets the real bill |
| Whether she agreed: a clear yes, not just "hmm" | Reads every amount aloud, then sends the list |
| What to do when something fails | Tries once more, then says so honestly |

## What real calls taught us

- We asked for 2 kg of potatoes and got four packs. The amount was counted twice, and the agent had not read it aloud. Now it counts once, and every amount is read back.
- We asked for 250 g of coriander and got 100 g. Now it adds packs until there is enough, and says when a size is different.
- A brand was misheard and the same product was offered again and again. Now it offers a product once, and searches again with a new spelling.

Each of these is now an automatic test or a rule for the agent. There are 45 tests.

## Try it

Open the judge link, enter your own number and tick the consent box. Your phone rings: you are Mummy. Then you become her child and open the list. The products, prices and cart are real. The demo stops before Zepto's payment page, so you are never charged.

## How it works

```
Phone call  ->  Voice agent (Halloo Converse)
                   |  look up choices / fill her cart / she said yes
                   v
             Vercel functions (api/agent)
                   |  pick by size, rating and price
                   v
             Zepto's official MCP server  ->  real cart and bill
                   |
                   v
             Web page and Telegram message  ->  child checks and pays
```

| Part | Where |
| --- | --- |
| Choosing the product | `lib/pick.js` |
| Cart, bill and order | `lib/basket.js` |
| Zepto login and calls | `lib/zepto.js` |
| Hindi numbers and read-back | `lib/speech.js` |
| Judge demo: calls, limits, privacy | `lib/judge.js`, `api/` |
| Judge screens | `public/` |
| Family app, run on a laptop | `server.js`, `family/`, `local/` |

Built with Node.js, plain HTML, CSS and JavaScript, Halloo Converse for voice, Zepto MCP, the Telegram Bot API, Vercel Functions and Vercel Blob.

## Safety

- The agent never asks for an OTP, card, password or address.
- She must say yes to the read-back before anything is sent.
- If the total changes before payment, the child is asked again.
- In the judge demo a judge can never buy anything: Pay stops before the UPI page. Only a signed link sent to the owner's own Telegram can open the real UPI page, once per list, and it can be switched off. The delivery address is never sent to our page.
- Our app does not save a judge's number, only a scrambled code of it to count calls. The call is recorded and our team gets a copy of the list, and the page says so before calling.
- Calls are limited: one at a time, three per number.

## Run it

Needs Node.js 20.11 or newer.

```
npm install
cp .env.example .env.local   # add your own keys
node server.js               # open http://localhost:4320
npm test
```

## Limits today

- One shop, Zepto, and one linked family.
- The agent places the call. Calling in needs a dedicated number.
- WhatsApp is planned. Telegram works now.
