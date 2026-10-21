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
export type ScreenView='cv'|'chat'|'jobs';
export function viewAfterSwipe(view:ScreenView,direction:SwipeDirection):ScreenView|null {
 const views:ScreenView[]=['cv','chat','jobs'];
 return views[views.indexOf(view)+(direction==='left'?1:-1)]??null;
}
