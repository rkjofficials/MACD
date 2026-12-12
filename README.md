# MACDEV

A mobile-first MAC address lookup tool built for **SOCNEPUER** by Rahul Kumar Jagat. Scan a QR code or barcode containing a MAC address, or enter one manually, to retrieve its manufacturer registration from [maclookup.app](https://maclookup.app/).

## Run locally

Open `index.html` from a local web server. Camera access requires HTTPS or a trusted local origin such as `localhost`. The scanner uses the browser camera and the `html5-qrcode` library loaded from unpkg; manual lookup remains available if camera access is unavailable.

## Privacy and limitations

Web browsers do not expose a phone's own Wi-Fi or Bluetooth MAC address to websites. MACDEV scans codes that contain an address instead. The scanned or entered address is sent to the public maclookup.app API for lookup; the page does not store it.
