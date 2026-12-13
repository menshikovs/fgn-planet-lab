import {spawnSync} from "node:child_process";
import {existsSync, mkdirSync} from "node:fs";
import {homedir, platform} from "node:os";
import {resolve} from "node:path";
const v = "0.2.108";
const manifest = "rust/fgn-wasm/Cargo.toml";
const local = resolve(".tooling", "wasm-bindgen-" + v + "-x86_64-pc-windows-msvc", "wasm-bindgen.exe");
const bindgen = process.env.WASM_BINDGEN || (platform()==="win32" && existsSync(local) ? local : "wasm-bindgen");
function run(command, args, env = process.env) {
  const process = spawnSync(command,args,{stdio:"inherit",env});
  if (process.error || process.status !== 0) throw new Error(command + " failed: " + (process.error?.message || process.status));
}
const version = spawnSync(bindgen,["--version"],{encoding:"utf8"});
if (version.stdout?.trim() !== "wasm-bindgen " + v) throw new Error("Install wasm-bindgen-cli " + v + " or set WASM_BINDGEN to its executable.");
const rustFlags = process.env.CARGO_ENCODED_RUSTFLAGS?.split("\u001f")
  ?? (process.env.RUSTFLAGS ?? "").split(/\s+/).filter(Boolean);
const remaps = [
  [resolve("."), "/build/project"],
  [resolve(process.env.CARGO_HOME ?? resolve(homedir(), ".cargo")), "/build/cargo"],
  [homedir(), "/build/user"],
];
for (const [source, replacement] of remaps) {
  rustFlags.push(`--remap-path-prefix=${source}=${replacement}`);
}
run("cargo",["build","--manifest-path",manifest,"--target","wasm32-unknown-unknown","--release","--locked"],
  {...process.env,CARGO_ENCODED_RUSTFLAGS:rustFlags.join("\u001f")});
mkdirSync("src/core/wasm",{recursive:true});
run(bindgen,["--target","web","--out-dir","src/core/wasm","--out-name","fgn",
  "rust/fgn-wasm/target/wasm32-unknown-unknown/release/fgn_web_wasm.wasm"]);
