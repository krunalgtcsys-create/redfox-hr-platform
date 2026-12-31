export type Job={id:string;slug:string;title:string;city:string;workMode:string;industry:string;experience:string;salaryMin?:number|null;salaryMax?:number|null;description:string;companyName?:string;employmentType?:string;createdAt:string;expiresAt?:string|null;status:string};
export type Page<T>={items:T[];total:number;page:number;pageSize:number;pages:number};
export type Jobs=Page<Job>&{facets:{cities:string[];modes:string[];industries:string[];experience:string[]}};
export type Editorial=string|{name?:string;title?:string;label?:string;description?:string;value?:string|number;url?:string};
export type Content={companyName:string;email:string;phone:string;address:string;whatsapp:string;instagram:string;services:Editorial[];industries:Editorial[];highlights:Editorial[];hours?:string;about?:string;socialPosts?:{title:string;url:string}[]};
