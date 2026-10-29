/** Server-only provider config. Same variable names as local .env.local take priority. */
export function providerConfig(env=process.env) {
  const first=(...names)=>names.find(name=>typeof env[name]==='string'&&env[name].trim())
  const keyName=first('COMETAPI_API_KEY','LUMINA_API_KEY','COMET_API_KEY','OPENAI_API_KEY')
  const baseName=first('COMETAPI_BASE_URL','LUMINA_BASE_URL','COMET_BASE_URL','OPENAI_BASE_URL')
  const base=(baseName?env[baseName].trim():'https://lumina.tripo3d.com/v1').replace(/\/+$/,'')
  let parsed
  try{parsed=new URL(base)}catch{throw Error('Invalid configured AI base URL')}
  if(parsed.protocol!=='https:'||!['lumina.tripo3d.com','api.cometapi.com'].includes(parsed.hostname)||parsed.username||parsed.password||parsed.search||parsed.hash||(parsed.port&&parsed.port!=='443'))throw Error('AI base URL must be the configured Lumina or CometAPI HTTPS endpoint')
  return {base,key:keyName?env[keyName].trim():'',provider:parsed.hostname==='lumina.tripo3d.com'?'lumina':'cometapi',baseName:baseName??'default',keyName:keyName??'unconfigured'}
}
