import { AmortizationModel } from '../shared/types';

/**
 * Strictly non-sensitive UI & simulator preferences persisted locally.
 * NEVER stores CPF, passwords, documents, bank details, or contracts.
 */
const STORAGE_KEY = 'credvance_ui_simulator_prefs_v1';

export interface NonSensitiveSimulatorPrefs {
  amount: number;
  installments: number;
  amortizationModel: AmortizationModel;
  preferredDueDay?: number;
}

export function loadSimulatorPrefs(): NonSensitiveSimulatorPrefs | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NonSensitiveSimulatorPrefs>;
    if (
      typeof parsed.amount === 'number' &&
      typeof parsed.installments === 'number' &&
      (parsed.amortizationModel === AmortizationModel.TAXA_50_8X ||
        parsed.amortizationModel === AmortizationModel.PRICE ||
        parsed.amortizationModel === AmortizationModel.SAC)
    ) {
      const dueDay =
        typeof parsed.preferredDueDay === 'number' && parsed.preferredDueDay >= 1 && parsed.preferredDueDay <= 30
          ? Math.round(parsed.preferredDueDay)
          : 10;
      return {
        amount: parsed.amount,
        installments: parsed.installments,
        amortizationModel: parsed.amortizationModel,
        preferredDueDay: dueDay,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveSimulatorPrefs(prefs: NonSensitiveSimulatorPrefs): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        amount: Number(prefs.amount),
        installments: Number(prefs.installments),
        amortizationModel: prefs.amortizationModel,
        ...(typeof prefs.preferredDueDay === 'number'
          ? { preferredDueDay: Math.min(Math.max(Math.round(prefs.preferredDueDay), 1), 30) }
          : {}),
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}
