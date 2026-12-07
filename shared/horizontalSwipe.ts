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
export const SCREEN_VIEWS:ScreenView[]=['cv','chat','jobs'];
/** A short attempt or a drag brought back to its origin must snap back. */
export function completesNavigationDrag(distance:number,width:number){
 return Math.abs(distance)>=Math.min(120,Math.max(64,width*.3));
}
export function viewAfterSwipe(view:ScreenView,direction:SwipeDirection):ScreenView|null {
 return SCREEN_VIEWS[SCREEN_VIEWS.indexOf(view)+(direction==='left'?1:-1)]??null;
}
