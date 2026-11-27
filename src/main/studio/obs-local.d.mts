import type {ObsSample} from '../../shared/studio';
export function readObs(password?:unknown):Promise<ObsSample>;
export function obsCommand(password:unknown,action:unknown,target?:unknown):Promise<void>;
