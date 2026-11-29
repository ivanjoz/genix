import { companyGlobalInfo } from '#services/config/company-global-info.svelte.ts'

// The company's system parameters: read from GET.company-global-info (companyGlobalInfo.systemParameters).

export interface ISystemParameter {
	ID: number;
	ValueText: string;
	ValueInts: number[];
	Value: number;
	Updated: number;
	UpdatedBy: number;
}

/** Saves the parameters and brings back the delta of `company-global-info`. */
export const saveSystemParameters = (records: ISystemParameter[]) =>
	companyGlobalInfo.writeAndSync('system-parameters', records)
