# The Mafias

Simple real-time multiplayer Mafia game for friends and family — **no robots, real players only**.

## How to Share Online (Free Link for Friends & Family)
1. Upload this folder to a **GitHub** repository.
2. Sign up free at **Render.com** (or **Railway.app**).
3. Click **New → Web Service**, select your GitHub repo:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
4. Render gives you a link like `https://the-mafias.onrender.com`.
5. Send that link on **WhatsApp** to your friends and family!
   - Anyone on iPhone or Android can tap **"Add to Home Screen"** so it opens like a real app.
   - One person taps **Create Room** and shares the **4-letter Room Code**.
   - Minimum **4 players** to start (Friend Zone Mafia is added automatically when **more than 6 players** join).

## How to Put on Google Play Store / Apple App Store
This project includes `capacitor.config.json`, so you can convert it into a real Play Store / App Store app using Capacitor:
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
npx cap add android
npx cap add ios
npx cap sync
```
1. Before running `npx cap sync`, set `window.SERVER_URL = "https://YOUR-RENDER-LINK.onrender.com"` at the top of `public/index.html` so the mobile app connects to your live server.
2. Open Android Studio (`npx cap open android`) to build the `.aab` for **Google Play Console** (requires a one-time $25 developer account) or Xcode (`npx cap open ios`) for the **Apple App Store** (requires a $99/year Apple Developer account).

## Player Count Rules
- **Under 4 players:** Cannot start.
- **4–5 players:** 1 Mafia + Citizen roles (no Friend Zone Mafia).
- **6 players:** 2 Mafias + Citizen roles (no Friend Zone Mafia).
- **7–10 players:** 2 Mafias + Friend Zone Mafia + Citizen roles.
