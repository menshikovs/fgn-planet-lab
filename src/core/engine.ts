import init,{Sampler,copy_f64,GradientBaseline} from './wasm/fgn';
import wasmUrl from './wasm/fgn_bg.wasm?url';
export {Sampler,copy_f64,GradientBaseline};
export const wasm=()=>init({module_or_path:wasmUrl});
