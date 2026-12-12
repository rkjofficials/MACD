# MACDEV

A mobile-first MAC address lookup tool built for **SOCNEPUER** by Rahul Kumar Jagat. Enter a MAC address to retrieve its manufacturer registration from [maclookup.app](https://maclookup.app/).

## Run locally

Open `index.html` from a local web server. Type the 12 hexadecimal digits of a MAC address; colons are inserted automatically. The complete API response is shown directly as pretty-printed JSON on a green-on-black Matrix-style interface. A brief SOC NEPUER shield animation plays during startup. The Main SOC NEPUER tab is a UI-only development notice; it does not search databases, accept identifiers, or collect personal data.

## Privacy and limitations

Web browsers do not expose a phone's own Wi-Fi or Bluetooth MAC address to websites. The entered address is sent to the public maclookup.app API for lookup using its JSONP endpoint; the page does not store it.
