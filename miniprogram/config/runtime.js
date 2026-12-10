// Cloud Run runtime configuration for wxacd102ff6eab464a (潘小兜老卤).
// To switch develop back to local loopback testing, set allowLocalDev: true.
const environments = {
  develop: {cloudEnvId:'prod-d9goetb9122635a8f', serviceName:'pandou', allowLocalDev:false, localBaseUrl:'http://127.0.0.1:18080'},
  trial: {cloudEnvId:'prod-d9goetb9122635a8f', serviceName:'pandou'},
  release: {cloudEnvId:'prod-d9goetb9122635a8f', serviceName:'pandou'}
};

function selectRuntime(version) {
  const config = environments[version] || {};
  return {runtimeVersion:version || 'unknown', cloudEnvId:config.cloudEnvId || '',
    serviceName:config.serviceName || 'pandou',
    allowLocalDev:version === 'develop' && config.allowLocalDev === true,
    localBaseUrl:version === 'develop' ? config.localBaseUrl : ''};
}

module.exports = {selectRuntime};
