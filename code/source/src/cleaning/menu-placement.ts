export type Side = 'left' | 'right'
export type Panel = { left:number; top:number; width:number }

/** 一级菜单贴在列头下方，子菜单逐级使用同一组实算的位置与方向。 */
export function menuTop(top:number, count:number, height:number) {
  return Math.max(4, Math.min(top, height - 4 - (count * 34 + 10)))
}

/** 优先延续展开方向，空间不足时翻转；窄屏也将面板限制在可见范围内。 */
export function placeChild(parent:Panel, anchorTop:number, count:number, viewport:{width:number;height:number}, preferred:Side) {
  const width=Math.min(172, Math.max(1,viewport.width-8))
  const room={left:parent.left-4, right:viewport.width-4-parent.left-parent.width}
  const other=preferred==='right'?'left':'right'
  const side:Side=room[preferred]>=width || (room[other]<width && room[preferred]>=room[other]) ? preferred : other
  const x=side==='left'?parent.left-width:parent.left+parent.width
  return {side, width, left:Math.max(4,Math.min(x,viewport.width-4-width)), top:menuTop(anchorTop,count,viewport.height)}
}
