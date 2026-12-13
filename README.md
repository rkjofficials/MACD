# MACDEV

A mobile-first MAC address lookup tool built for **SOCNEPUER** by Rahul Kumar Jagat. Enter a MAC address to retrieve its manufacturer registration.

## Run locally

Run `node server.js` from the project directory, then open `http://localhost:8000`. The local server proxies SOCSee and PSCAN requests; MAC lookups run in the browser against the bundled IEEE MA-L, MA-M, and MA-S registry snapshot. GitHub Pages can serve the same MAC lookup without a backend. Requires Node.js 18 or newer to run locally. Refresh the snapshot with `node scripts/update-mac-prefixes.js`, which downloads the official CSV registries from the IEEE Registration Authority. Lookups match the longest registered prefix; the displayed data includes the registry type and snapshot date. Bulk scans support up to 25 unique addresses and use the same local dataset.

The original signal is 100 only when the prefix is vendor-registered and the global-assignment bit is set. The randomized signal is 75 when the local-address bit is set; this can indicate randomization but can also be manually assigned. The offline registry cannot identify addresses flagged by a live randomization API. These are rule-based signals, not probabilities or proof that an address is authentic; MAC addresses can be spoofed. A brief SOC NEPUER shield animation plays during startup. The SOC NEPUER tab remains a UI-only development notice; it does not search databases, accept identifiers, or collect personal data.

The SOCSee tab supports file scans (up to 32 MiB), file reports by MD5/SHA-1/SHA-256, URL scans and reports, and domain and IP reports. Enter your own VirusTotal API key; it is used for the current page session and not persisted. The key is sent from your browser to the local proxy and forwarded to VirusTotal. SOCSee and PSCAN require the Node server and are not available when the site is served from GitHub Pages. Keep this local-only app private; do not expose the server publicly. VirusTotal free API keys have strict quotas and terms; API access and rate limits depend on your account.

The PSCAN tab uses portscan.com's fast or deep TCP scan API. The service scans only the public IP of the machine running this MACDEV server; the UI has no target-address field. You must confirm that you own or administer that IP before starting a scan. The API logs requests, rate-limits use, and retains scan results for up to 24 hours; review its terms and privacy policy before use.

## Privacy and limitations

Web browsers do not expose a phone's own Wi-Fi or Bluetooth MAC address to websites. MAC addresses entered into the lookup are matched locally against the bundled IEEE snapshot and are not sent to an API. The snapshot may not include every assignment or indicate whether a specific address is randomized.

VirusTotal requests send the entered indicator or file to VirusTotal. Uploaded files may be shared with VirusTotal's security partners and community; do not upload sensitive or confidential files. This interface does not save the API key or scan responses.
