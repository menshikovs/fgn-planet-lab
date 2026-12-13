import type {PlanetConfig} from '../core/config';
import type {MapKind} from '../export/production';
export type Request = {id:number;revision:number;params:PlanetConfig} & (
  {kind:'planet';preview:boolean;grid?:number} | {kind:'lesson';dimension:number;alternate:boolean} |
  {kind:'export';format:MapKind;width:number} | {kind:'bench'} | {kind:'verify';data:unknown});

