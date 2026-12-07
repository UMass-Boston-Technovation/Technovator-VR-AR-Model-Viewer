# Babylon.js AR/VR Model Viewer

This small project shows how to use Babylon.js to view GLB models and enter AR/VR (WebXR) from a browser.

Files
- `index.html` / `app.js` — the viewer. Users log in, upload models (`.glb` recommended; `.gltf` with embedded data and `.obj` also load) and view them in the browser, in VR, or in AR (camera passthrough on phones and headsets).
- `register.html`, `reset-password.html`, `settings.html` — account pages.
- `supabase/functions/delete-account/` — Edge Function that deletes a user's models and login.

Supabase setup
- Models live in the `models` storage bucket under `<user id>/<file name>`. The app loads them through signed URLs, so the bucket can (and should) be **private**. Users need storage policies that let them list, read, upload to and update files in their own folder.
- Deploy the account deletion function with `supabase functions deploy delete-account`. Without it, Delete Account shows an error and deletes nothing.
- Add `reset-password.html` on your site to Auth > URL Configuration > Redirect URLs so password reset links work.

Quick notes
- WebXR needs a secure context (HTTPS) or localhost.
- The VR / AR button only appears where the browser supports at least one of them.
- Babylon.js and supabase-js are pinned to exact versions in the HTML files. Update the version numbers there on purpose rather than relying on "latest".

Run locally (PowerShell)
Using Python 3 (built-in):

```powershell
# from the project root
python -m http.server 8000
# then open http://localhost:8000 in your browser
```

Using Node (http-server):

```powershell
# install once
npm install -g http-server
# from project root
http-server -p 8000 -c-1
# then open http://localhost:8000
```

Or use the npm script included in `package.json` (requires running `npm install` first):

```powershell
npm install
npm start
```

Tips
- For AR, test on a device with WebXR support (modern Android with Chrome or other WebXR-enabled browsers). Desktop browsers typically only support immersive VR via a headset.

Enjoy!
# technovator-360-viewer
