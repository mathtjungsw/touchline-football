export function cupTrophies(season,id,now) {
  const final=season?.gates?.c2m1;
  const count=(season?.circuit?.titles?.[id]||0)+Number(final?.w===id && final?.end<=now);
  if (!Number.isSafeInteger(count) || count<1) return '';
  const label='컵대회 누적 우승 '+count+'회';
  const cup=big=>'<svg class="tl-cup-icon" width="'+(big?24:15)+'" height="'+(big?24:15)+'" viewBox="0 0 24 24">'+
    '<path d="M5 5H1Q1 13 8 13M19 5H23Q23 13 16 13" fill="none" stroke="currentColor" stroke-width="2"/>'+
    '<path fill="currentColor" d="M4 2H20Q20 15 13.5 16V19H17L19 22H5L7 19H10.5V16Q4 15 4 2"/>'+
    (big?'<text x="12" y="13" text-anchor="middle" fill="#382300" style="font:900 12px Arial;text-shadow:none">5</text>':'')+'</svg>';
  return '<button type="button" class="tl-title-badge tl-cup-titles" data-action="title-total" aria-label="'+label+'" title="'+label+'">'+
    '<span aria-hidden="true">'+cup(true).repeat(Math.floor(count/5))+cup(false).repeat(count%5)+'</span></button>';
}

export function titleStars(count) {
  if (!Number.isSafeInteger(count) || count<1) return '';
  const five='<span class="tl-five">5</span>';
  const label='시즌 누적 우승 '+count+'회';
  return '<button type="button" class="tl-title-badge" data-action="title-total" aria-label="'+label+'" title="'+label+'">'+
    '<span aria-hidden="true">'+five.repeat(Math.floor(count/5))+'★'.repeat(count%5)+'</span></button>';
}
