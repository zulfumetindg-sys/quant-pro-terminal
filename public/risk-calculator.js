(function(root){
  "use strict";
  function calculate(input){
    const x=input||{};
    const balanceEUR=Number(x.balanceEUR);
    const riskPercent=Number(x.riskPercent);
    const entryPrice=Number(x.entryPrice);
    const stopPrice=Number(x.stopPrice);
    const contractSize=Number(x.contractSize);
    const usdToEur=Number(x.usdToEur);
    const minVolume=Number(x.minVolume);
    const volumeStep=Number(x.volumeStep);
    const roundTripCostEURPerLot=Number(x.roundTripCostEURPerLot);
    if(!Number.isFinite(balanceEUR)||balanceEUR<=0) return {ok:false,status:"BLOCKED",reason:"INVALID_ACCOUNT_BALANCE"};
    if(!Number.isFinite(riskPercent)||riskPercent<=0||riskPercent>2) return {ok:false,status:"BLOCKED",reason:"RISK_LIMIT_MUST_BE_0_TO_2_PERCENT",riskBudgetEUR:+(balanceEUR*0.02).toFixed(2)};
    const riskBudgetEUR=+(balanceEUR*riskPercent/100).toFixed(2);
    const required={entryPrice,stopPrice,contractSize,usdToEur,minVolume,volumeStep,roundTripCostEURPerLot};
    const missing=Object.entries(required).filter(([,v])=>!Number.isFinite(v)||v<=0).map(([k])=>k);
    if(missing.length) return {ok:false,status:"BLOCKED",reason:"BROKER_SPEC_OR_COST_DATA_MISSING",missing,riskBudgetEUR};
    if(entryPrice===stopPrice) return {ok:false,status:"BLOCKED",reason:"INVALID_STOP_DISTANCE",riskBudgetEUR};
    const stopDistance=Math.abs(entryPrice-stopPrice);
    const stopRiskEURPerLot=stopDistance*contractSize*usdToEur;
    const totalRiskEURPerLot=stopRiskEURPerLot+roundTripCostEURPerLot;
    if(!Number.isFinite(totalRiskEURPerLot)||totalRiskEURPerLot<=0) return {ok:false,status:"BLOCKED",reason:"INVALID_RISK_PER_LOT",riskBudgetEUR};
    const rawVolume=riskBudgetEUR/totalRiskEURPerLot;
    const steps=Math.floor((rawVolume+1e-10)/volumeStep);
    const volume=Number((steps*volumeStep).toFixed(8));
    const minimumVolumeRiskEUR=Number((minVolume*totalRiskEURPerLot).toFixed(2));
    if(volume<minVolume) return {ok:false,status:"BLOCKED",reason:"MINIMUM_VOLUME_EXCEEDS_RISK_BUDGET",riskBudgetEUR,minimumVolumeRiskEUR,rawVolume};
    const estimatedRiskEUR=Number((volume*totalRiskEURPerLot).toFixed(2));
    if(estimatedRiskEUR>riskBudgetEUR+0.01) return {ok:false,status:"BLOCKED",reason:"RISK_CAP_EXCEEDED_AFTER_ROUNDING",riskBudgetEUR,estimatedRiskEUR};
    return {ok:true,status:"CALCULATED_NOT_BROKER_VERIFIED",volume,riskBudgetEUR,estimatedRiskEUR,
      stopRiskEUR:Number((volume*stopRiskEURPerLot).toFixed(2)),
      estimatedRoundTripCostEUR:Number((volume*roundTripCostEURPerLot).toFixed(2)),
      stopDistancePrice:Number(stopDistance.toFixed(5)),rawVolume};
  }
  const api={calculate};
  if(typeof module!=="undefined"&&module.exports) module.exports=api;
  root.QuantRiskCalculator=api;
})(typeof globalThis!=="undefined"?globalThis:this);
