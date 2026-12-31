#!/bin/bash
# Bundles the 3D scene after a change in site/src. Needs `npm install` in promo/ once.
cd "$(dirname "$0")/../promo" && NODE_PATH=node_modules npm run -s site
