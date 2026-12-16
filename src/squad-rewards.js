import {acquiredProgress} from './club-collection.js';

export const WELCOME = Array.from({length:5},(_,i)=>'first-login-'+(i+1));
export const CHOICES=['GK','DF','MF','FW'].map(p=>'welcome-pick-'+p);
export function welcomeOptions(profile,firstIds) {
  const opened=profile.receiptIds||[];
  const selecting=profile.chooseFifth===true && !opened.includes(WELCOME[4]) && !CHOICES.some(id=>opened.includes(id));
  const active=selecting && WELCOME.slice(0,4).every(id=>opened.includes(id));
  return {firstIds:profile.chooseFifth?firstIds.filter(id=>id!==WELCOME[4]):firstIds,selecting,active};
}
export function packCredit(profile,ids,duplicates,eligible=true,count=1){
  const progress=acquiredProgress(profile,ids);
  const opened=profile.openedStandard||0;
  const bonus=eligible && opened%10+count>=10 ? 1:0;
  const fields={progress,tickets:profile.tickets+duplicates+bonus,...(eligible?{openedStandard:opened+count}:{})};
  return {fields,bonus};
}
export function ticketInfo(profile,season){
  const total=profile.tickets||0,opened=(profile.openedStandard||0)%10;
  const available=season?['GK','DF','MF','FW'].map(role=>Math.max(0,8-profile.receiptIds.filter(id=>id.startsWith('p-'+season.id+'-'+role+'-')).length)):[];
  return {total,opened,available,exchanges:Math.min(available.reduce((a,b)=>a+b,0),Math.floor(total/4))};
}
