import { Store } from '../storage/database';
export const sourceKinds=['organic','direct','referral','partner','job-board','social','campaign'] as const;
export const publicCode=/^[a-z0-9][a-z0-9-]{1,39}$/;

export function attachReferral(store:Store,recordId:string,cookie:string|undefined,now:string) {
 const value=cookie?.split(';').map(s=>s.trim()).find(v=>v.startsWith('redfox_referral='))?.slice(16);
 if(!value||!publicCode.test(value))return;
 // Intake can be bootstrapped in isolation without the optional integrations schema.
 if(!store.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='redfox_referrals'").get())return;
 store.db.prepare(`INSERT OR IGNORE INTO redfox_attribution(record_id,code,source,status,created_at)
  SELECT ?,code,source,'pending',? FROM redfox_referrals WHERE code=? AND active=1`).run(recordId,now,value);
}
