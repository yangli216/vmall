// Cloud Run runtime configuration for wx2a1980f2a5e8e42c (潘小兜老卤).
// To switch develop back to local loopback testing, set allowLocalDev: true.
const environments = {
  develop: {cloudEnvId:'prod-d1gudwnimd3ddc66c', serviceName:'panxiaodou', allowLocalDev:false, localBaseUrl:'http://127.0.0.1:18080'},
  trial: {cloudEnvId:'prod-d1gudwnimd3ddc66c', serviceName:'panxiaodou'},
  release: {cloudEnvId:'prod-d1gudwnimd3ddc66c', serviceName:'panxiaodou'}
};

function selectRuntime(version) {
  const config = environments[version] || {};
  return {runtimeVersion:version || 'unknown', cloudEnvId:config.cloudEnvId || '',
    serviceName:config.serviceName || 'panxiaodou',
    allowLocalDev:version === 'develop' && config.allowLocalDev === true,
    localBaseUrl:version === 'develop' ? config.localBaseUrl : ''};
}

module.exports = {selectRuntime};
