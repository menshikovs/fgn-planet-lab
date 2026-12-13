import {readFileSync,writeFileSync} from "node:fs";
const presets=JSON.parse(readFileSync("public/presets/planets.json","utf8"));
const climates=JSON.parse(readFileSync("public/presets/same-seed.json","utf8"));
writeFileSync("src/core/reference-presets.json",JSON.stringify({presets,climates}));
