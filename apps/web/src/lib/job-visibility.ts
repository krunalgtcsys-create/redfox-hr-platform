import type {Job} from "@/types/platform";
export function isDemoJob(job:Job){
 return job.companyName?.trim().toLowerCase()==="demo opening" || /\b(?:illustrative vacancy for testing|synthetic(?: demo)? (?:opening|vacancy|job))\b/i.test(job.description);
}
