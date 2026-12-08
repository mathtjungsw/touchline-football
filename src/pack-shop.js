const bundles = [
  {count:1,bonus:0,price:100},
  {count:5,bonus:1,price:500},
  {count:10,bonus:5,price:1000},
];
const packLabel = ({count,bonus})=>count+(bonus ? '+'+bonus : '')+'팩';
const details = ({count,bonus})=>{
  const packs=count+bonus;
  return (bonus ? '총 '+packs+'팩 · ' : '')+'선수 카드 '+packs*3+'장';
};
const priceLabel = price=>price.toLocaleString('ko-KR')+'원';

export function openPackShop(openDialog,dialog,clubName) {
  openDialog('카드팩 구매',`<fieldset class="tl-shop-options">
    <legend>구매할 묶음</legend>
    ${bundles.map((bundle,index)=>`<label class="tl-shop-option">
      <input type="radio" name="tl-shop-bundle" value="${index}"${index===0?' checked':''}>
      <span><strong>${packLabel(bundle)}</strong><span>${details(bundle)}</span></span>
      <b>${priceLabel(bundle.price)}</b>
    </label>`).join('')}
    </fieldset>
    <div class="tl-shop-payment">
      <h3>개별 입금 · 입금 확인 후 지급</h3>
      <p>구매 내용을 운영자에게 보내고 입금 방법을 안내받아 주세요. 입금이 확인되면 카드팩 탭에 미개봉 팩이 도착합니다.</p>
      <p class="tl-quiet">선수 카드는 카드팩 탭에 표시된 등급별 확률로 나옵니다.</p>
    </div>
    <button type="button" class="tl-btn tl-primary" id="tl-shop-copy">구매 내용 복사</button>
    <textarea id="tl-shop-request" aria-label="복사할 구매 내용" readonly hidden></textarea>
    <p id="tl-shop-status" class="tl-status" role="status" hidden></p>`);
  const options=dialog.querySelector('.tl-shop-options');
  const button=dialog.querySelector('#tl-shop-copy');
  const request=dialog.querySelector('#tl-shop-request');
  const status=dialog.querySelector('#tl-shop-status');
  options.addEventListener('change',()=>{
    request.hidden=true;
    status.hidden=true;
  });
  button.addEventListener('click',async()=>{
    const bundle=bundles[options.querySelector('input:checked').value];
    const text=['터치라인 카드팩 구매 문의','구단명 '+clubName,
      packLabel(bundle)+' ('+details(bundle)+') · '+priceLabel(bundle.price),'개별 입금 방법을 안내해 주세요.'].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      status.textContent='구매 내용을 복사했습니다.';
    } catch {
      request.value=text;
      request.hidden=false;
      request.focus();
      request.select();
      status.textContent='위 내용을 복사해 운영자에게 보내 주세요.';
    }
    status.hidden=false;
  });
}
