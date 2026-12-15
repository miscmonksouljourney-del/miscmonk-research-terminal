"use strict";
importScripts("monte-carlo-core.js?v=performance-parity-1");
const {HORIZON,PATHS,STEP,sessionBlocks,simulate}=self.miscMonkMonteCarlo;
self.onmessage=({data:{rows,cover}})=>{
 const {blocks,reason}=sessionBlocks(cover,rows);
 self.postMessage(reason?{reason}:{horizon:HORIZON,paths:PATHS,step:STEP,...simulate(blocks)});
};
