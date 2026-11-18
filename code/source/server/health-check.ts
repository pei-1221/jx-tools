export {}
// Run from an external monitoring service as well as the host; a local check alone cannot detect public outages.
const url=process.env.JX_HEALTH_URL ?? `http://127.0.0.1:${process.env.JX_PORT ?? process.env.PORT ?? '8787'}/api/health`
try {
  const response=await fetch(url,{signal:AbortSignal.timeout(5000)})
  if (!response.ok || (await response.json() as {ok?:boolean}).ok !== true) throw new Error('unhealthy')
  console.log('JX API 正常')
} catch { console.error('JX API 不可用，请检查服务、磁盘和反向代理');process.exitCode=1 }
