const postedAt = new Intl.DateTimeFormat('ko-KR',{
  timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short',
});

export function createFeedbackBoard(root,store,{openDialog,closeDialog,escape}) {
  const get = selector => root.querySelector(selector);
  const list = get('#tl-feedback-posts');
  const status = text => { get('#tl-feedback-status').textContent=text; };
  let posts = [], next = null, loading = false, draft = null, generation = 0, request = 0;
  let owner = null, busy = false, loaded = false;

  function render(openPostId) {
    const expanded = new Set([...list.querySelectorAll('details[open]')].map(el=>el.dataset.id));
    if (openPostId) expanded.add(openPostId);
    list.innerHTML = posts.map(post=>{
      const date = post.createdAt.toDate();
      const admin = post.authorId===owner ?
        '<div class="tl-head-actions tl-feedback-actions"><button class="tl-btn" type="button" data-action="feedback-edit" data-id="'+post.id+
        '">수정</button><button class="tl-btn" type="button" data-action="feedback-remove" data-id="'+post.id+
        '">삭제</button></div>' : '';
      return '<article class="tl-panel"><details data-id="'+post.id+'"'+(expanded.has(post.id)?' open':'')+
        '><summary class="tl-feedback-summary"><b>'+escape(post.title)+'</b><span class="tl-quiet tl-feedback-meta">'+
        escape(post.ownerName)+' · '+escape(post.clubName)+' · <time datetime="'+date.toISOString()+'">'+postedAt.format(date)+'</time>'+
        (post.version>0?' · 수정됨':'')+'</span></summary><p class="tl-feedback-body">'+escape(post.body)+'</p>'+admin+'</details></article>';
    }).join('');
    const more = get('[data-action=feedback-more]');
    more.hidden = !next;
    more.disabled = loading;
    get('[data-action=feedback-refresh]').disabled=loading;
  }

  async function load(append=false,message='',openPostId) {
    if (append && (loading || !next)) return;
    const session = generation;
    const read = ++request;
    loading = true;
    render();
    status('의견을 불러오는 중입니다.');
    try {
      const page = await store.feedbackPage(append ? next : null);
      if (session!==generation || read!==request) return;
      posts = append ? [...new Map([...posts,...page.posts].map(post=>[post.id,post])).values()] : page.posts;
      next = page.next;
      loaded = true;
      status(message || (posts.length ? '' : '아직 등록된 의견이 없습니다.'));
    } catch {
      if (session===generation && read===request) status(message ?
        message+' 목록을 새로고침해 주세요.' : '의견을 불러오지 못했습니다. 새로고침을 눌러 주세요.');
    } finally {
      if (session===generation && read===request) {
        loading = false;
        render(openPostId);
      }
    }
  }

  function compose(post) {
    draft = post || {id:store.newFeedbackId(),version:null,title:'',body:''};
    openDialog(post ? '의견 수정' : '의견 쓰기','<form id="tl-feedback-form">'+
      '<div class="tl-feedback-field"><label for="tl-feedback-title">제목</label>'+
      '<input id="tl-feedback-title" name="title" maxlength="80" required value="'+escape(draft.title)+'"></div>'+
      '<div class="tl-feedback-field"><label for="tl-feedback-body">내용</label>'+
      '<textarea id="tl-feedback-body" name="body" maxlength="1500" rows="6" required>'+escape(draft.body)+'</textarea></div>'+
      '<p class="tl-status" id="tl-feedback-form-status" role="status"></p>'+
      '<button class="tl-btn tl-primary" type="submit">'+(post?'수정 저장':'의견 등록')+'</button></form>');
    get('#tl-feedback-form input').focus();
  }

  function askRemove(post) {
    openDialog('의견 삭제','<p class="tl-quiet">‘'+escape(post.title)+'’ 글을 삭제할까요?</p>'+
      '<p class="tl-status" id="tl-feedback-form-status" role="status"></p>'+
      '<div class="tl-head-actions"><button class="tl-btn" type="button" data-action="close">취소</button>'+
      '<button class="tl-btn tl-primary" type="button" data-action="feedback-delete" data-id="'+post.id+'">삭제 확인</button></div>');
  }

  async function mutate(control,job,message,openPostId) {
    if (busy) return;
    const session = generation;
    const formStatus = get('#tl-feedback-form-status');
    busy = true;
    control.disabled = true;
    formStatus.textContent='저장 중입니다.';
    try {
      await job();
      if (session!==generation) return;
      if (control.isConnected && !get('#tl-overlay').hidden) closeDialog();
      await load(false,message,openPostId);
    } catch (error) {
      if (session===generation && formStatus.isConnected) formStatus.textContent=error.code==='permission-denied' ?
        '이 의견을 변경할 권한이 없습니다.' : error.message;
    } finally {
      if (session===generation) {
        busy = false;
        control.disabled = false;
      }
    }
  }

  return {
    selectAccount(uid) {
      if (owner===uid) return;
      owner=uid;
      generation++;
      posts=[];
      next=null;
      loading=busy=loaded=false;
      draft=null;
      status('');
      render();
    },
    enter() {
      if (!loaded) void load();
    },
    click(button) {
      const post = posts.find(item=>item.id===button.dataset.id && item.authorId===owner);
      switch (button.dataset.action) {
        case 'feedback-refresh': void load(); break;
        case 'feedback-more': void load(true); break;
        case 'feedback-write': compose(); break;
        case 'feedback-edit': if (post) compose(post); break;
        case 'feedback-remove': if (post) askRemove(post); break;
        case 'feedback-delete':
          if (post) void mutate(button,()=>store.deleteFeedback(post),'의견을 삭제했습니다.');
          break;
      }
    },
    submit(form) {
      if (!draft || busy) return;
      const values = new FormData(form);
      const title=values.get('title').trim(), body=values.get('body').trim();
      if (!title || !body) {
        get('#tl-feedback-form-status').textContent='제목과 내용을 입력해 주세요.';
        return;
      }
      const editing=draft.version!==null;
      const update = {...draft,title,body};
      void mutate(form.querySelector('button[type=submit]'),()=>store.saveFeedback(update),
        editing?'의견을 수정했습니다.':'의견을 등록했습니다.',update.id);
    },
  };
}
