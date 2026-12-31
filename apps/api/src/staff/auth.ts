import {CanActivate,ExecutionContext,ForbiddenException,Injectable,UnauthorizedException} from '@nestjs/common';
import {createHash,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
import type {Request,Response} from 'express';
import {Store} from '../storage/database';
import {parse,staffLogin} from '../common/validation';
export type Staff={email:string,role:'admin'|'recruiter'|'publisher'};
export type StaffRequest=Request&{staff:Staff};
const cookie='redfox_staff_session';
const lifetime=8*60*60*1000;
const sha=(t:string)=>createHash('sha256').update(t).digest('hex');
const hash=(password:string,salt:Buffer)=>scryptSync(password,salt,32);
@Injectable()
export class AuthService {
 private readonly profiles:Array<Staff&{hash:Buffer,salt:Buffer}>;
 private readonly salt=randomBytes(32);
 constructor(private readonly store:Store){
  this.profiles=(['admin','recruiter','publisher'] as const).flatMap(role=>{
   const prefix='REDFOX_'+role.toUpperCase();
   const email=process.env[prefix+'_EMAIL']?.trim().toLowerCase(), password=process.env[prefix+'_PASSWORD'];
   if(!email&&!password)return [];
   if(!email||!password||password.length<12)throw new Error(prefix+' email and a password of at least 12 characters are required.');
   const salt=randomBytes(32);return [{email,role,salt,hash:hash(password,salt)}];
  });
  if(new Set(this.profiles.map(x=>x.email)).size!==this.profiles.length)throw new Error('Staff profile emails must be unique.');
  if(process.env.NODE_ENV==='production'&&!this.profiles.some(x=>x.role==='admin'))throw new Error('Configure the RedFox admin before starting in production.');
 }
 signIn(body:unknown,res:Response){
  const d=parse(staffLogin,body);
  const profile=this.profiles.find(p=>p.email===d.email);
  const attempt=hash(d.password,profile?.salt??this.salt);
  if(!timingSafeEqual(attempt,profile?.hash??Buffer.alloc(32))||!profile)throw new UnauthorizedException('Email or password was not recognized.');
  const token=randomBytes(32).toString('hex'),expires=Date.now()+lifetime;
  this.store.atomic(()=>{
   this.store.db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
   this.store.db.prepare('INSERT INTO sessions(token_hash,email,role,expires) VALUES(?,?,?,?)').run(sha(token),profile.email,profile.role,expires);
   this.store.audit(profile.email,'staff.login',profile.email);
  });
  res.cookie(cookie,token,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',maxAge:lifetime,path:'/'});
  return {email:profile.email,role:profile.role};
 }
 private token(req:Request){
  const v=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1);
  return v&&/^[0-9a-f]{64}$/.test(v)?v:undefined;
 }
 verify(req:Request):Staff{
  const token=this.token(req), x=token?this.store.db.prepare('SELECT email,role FROM sessions WHERE token_hash=? AND expires>?').get(sha(token),Date.now()):undefined;
  if(!x||!this.profiles.some(p=>p.email===x.email&&p.role===x.role))throw new UnauthorizedException('Sign in to the staff workspace.');
  return {email:String(x.email),role:x.role as Staff['role']};
 }
 signOut(req:Request,res:Response){
  const token=this.token(req);
  if(token)this.store.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token));
  res.clearCookie(cookie,{path:'/',httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production'});
  return {ok:true};
 }
}
@Injectable()
export class StaffGuard implements CanActivate{
 constructor(private readonly auth:AuthService){}
 canActivate(ctx:ExecutionContext){const req=ctx.switchToHttp().getRequest<StaffRequest>();req.staff=this.auth.verify(req);return true;}
}
export function permit(req:StaffRequest,...roles:Staff['role'][]){
 if(!roles.includes(req.staff.role))throw new ForbiddenException('Your staff role cannot perform this action.');
}
