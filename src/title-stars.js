export function titleStars(count) {
  if (!Number.isSafeInteger(count) || count<1) return '';
  const five='<span class="tl-five">5</span>';
  const label='시즌 누적 우승 '+count+'회';
  return '<button type="button" class="tl-title-badge" data-action="title-total" aria-label="'+label+'" title="'+label+'">'+
    '<span aria-hidden="true">'+five.repeat(Math.floor(count/5))+'★'.repeat(count%5)+'</span></button>';
}
