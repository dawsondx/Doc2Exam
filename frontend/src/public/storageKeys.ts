import { isPublicMockAi } from "../demo/mode";

export const DEMO_ENTRY_HREF = "./demo/#/prepare";
export const PRODUCTION_ENTRY_HREF = "../#/prepare";

export interface PublicStorageKeys {
  dbName: string;
  byokSettings: string;
  byokSecret: string;
  byokProbe: string;
  draft: string;
  pointCountsPrefix: string;
}

export function getPublicStorageKeys(mock: boolean = isPublicMockAi): PublicStorageKeys {
  if (mock) {
    return {
      dbName: "ai-quiz-public-demo",
      byokSettings: "ai-quiz-demo-byok-settings",
      byokSecret: "ai-quiz-demo-byok-key",
      byokProbe: "ai-quiz-demo-byok-probe",
      draft: "tiyin-demo-draft",
      pointCountsPrefix: "demo-point-counts:",
    };
  }
  return {
    dbName: "ai-quiz-public",
    byokSettings: "ai-quiz-byok-settings",
    byokSecret: "ai-quiz-byok-key",
    byokProbe: "ai-quiz-byok-probe",
    draft: "tiyin-draft",
    pointCountsPrefix: "point-counts:",
  };
}
