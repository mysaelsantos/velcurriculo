export type SwipeDirection='left'|'right';
export function swipeAxis(dx:number,dy:number):'horizontal'|'vertical'|null {
 const x=Math.abs(dx),y=Math.abs(dy);
 if(Math.max(x,y)<10)return null;
 if(x>=y*1.4)return 'horizontal';
 return y>=x*1.4?'vertical':null;
}
export function horizontalSwipe(dx:number,dy:number,threshold=64):SwipeDirection|null {
 return Math.abs(dx)>=threshold&&swipeAxis(dx,dy)==='horizontal'?(dx<0?'left':'right'):null;
}
export function viewAfterSwipe(view:'cv'|'chat',direction:SwipeDirection):'cv'|'chat'|null {
 return view==='cv'&&direction==='left'?'chat':view==='chat'&&direction==='right'?'cv':null;
}
