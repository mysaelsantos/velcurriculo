import assert from 'node:assert/strict';
import {completesNavigationDrag,swipeAxis,viewAfterSwipe} from '../shared/horizontalSwipe.js';
for(const width of[320,390,844]){
 assert.equal(completesNavigationDrag(35,width),false);
 assert.equal(completesNavigationDrag(-35,width),false);
 assert.equal(completesNavigationDrag(width*.55,width),true);
 assert.equal(completesNavigationDrag(-width*.55,width),true);
 assert.equal(completesNavigationDrag(0,width),false,'Returning the finger to the start cancels the attempt');
}
assert.equal(swipeAxis(9,2),null);assert.equal(swipeAxis(15,95),'vertical');
assert.equal(viewAfterSwipe('cv','left'),'chat');assert.equal(viewAfterSwipe('chat','left'),'jobs');
assert.equal(viewAfterSwipe('jobs','right'),'chat');assert.equal(viewAfterSwipe('chat','right'),'cv');
assert.equal(viewAfterSwipe('cv','right'),null);assert.equal(viewAfterSwipe('jobs','left'),null);
console.log('PASS navigation gestures: completion thresholds, reversed attempts, direction locking and page boundaries');
