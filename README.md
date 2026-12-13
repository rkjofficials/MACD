# MACDEV

A mobile-first MAC address lookup tool built for **SOCNEPUER** by Rahul Kumar Jagat. Enter a MAC address to retrieve its manufacturer registration.

## Run locally

Run `node server.js` from the project directory, then open `http://localhost:8000`. This local server hosts the app and proxies MACLookup and SOCSee requests to their APIs, avoiding browser cross-origin restrictions. Requires Node.js 18 or newer. Type the 12 hexadecimal digits of a MAC address; colons are inserted automatically. The complete single-address API response is shown directly below its lookup form as pretty-printed JSON. A bulk scan accepts up to 25 unique MAC addresses and sends no more than 25 lookups per second, pausing when the API's rate-limit headers indicate the current window is exhausted. Its scorecard reports successful lookups, lookup errors, the number of API-flagged randomized addresses, and their MAC addresses. Results show the MACLookup randomized flag, vendor registration, and global/local assignment-bit signals. The original signal is 100 only when the prefix is vendor-registered and the global-assignment bit is set; the randomized signal is 100 when the API flags it and 75 for the local bit alone. These are rule-based evidence scores, not probabilities or proof that an address is authentic; MAC addresses can be spoofed. A brief SOC NEPUER shield animation plays during startup. The SOC NEPUER tab remains a UI-only development notice; it does not search databases, accept identifiers, or collect personal data.

The SOCSee tab supports file scans (up to 32 MiB), file reports by MD5/SHA-1/SHA-256, URL scans and reports, and domain and IP reports. Enter your own VirusTotal API key; it is used for the current page session and not persisted. The key is sent from your browser to the local proxy and forwarded to VirusTotal. Keep this local-only app private; do not expose the server publicly. VirusTotal free API keys have strict quotas and terms; API access and rate limits depend on your account.

The PSCAN tab uses portscan.com's fast or deep TCP scan API. The service scans only the public IP of the machine running this MACDEV server; the UI has no target-address field. You must confirm that you own or administer that IP before starting a scan. The API logs requests, rate-limits use, and retains scan results for up to 24 hours; review its terms and privacy policy before use.

## Privacy and limitations

Web browsers do not expose a phone's own Wi-Fi or Bluetooth MAC address to websites. Entered addresses are sent by the local server to the public maclookup.app API; the page does not store them.

VirusTotal requests send the entered indicator or file to VirusTotal. Uploaded files may be shared with VirusTotal's security partners and community; do not upload sensitive or confidential files. This interface does not save the API key or scan responses.
