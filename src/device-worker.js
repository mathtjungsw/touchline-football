import {runPreparedMatch} from './browser-match.js';

self.onmessage=({data})=>{
  try {self.postMessage({match:runPreparedMatch(data.season,data.fixture,data.input,new Map(data.cards))});}
  catch(error){self.postMessage({error:error.message});}
};
