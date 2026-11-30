import {reuseTemplates,type ProjectSpace} from '../domain/local-project'

/** 跨登录保存仅写入本次登录确认的账号。重名覆盖带旧值校验。 */
export async function saveGuestTemplate<T>(space:ProjectSpace,module:'attendance'|'cleaning',name:string,value:T) {
  const items=await reuseTemplates<T>(space,module)
  const previous=Object.hasOwn(items,name)?items[name]:undefined
  if(previous!==undefined&&!window.confirm('当前账号已有「'+name+'」。确定覆盖？取消后可修改名称另存。'))throw Error('请修改名称后另存。')
  return reuseTemplates<T>(space,module,{name,value,expected:previous})
}
