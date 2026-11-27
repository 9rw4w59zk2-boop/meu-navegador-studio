// Geometria de janelas de demonstração, sem perfis reais, proxies ou sites externos.
export function demoBounds(area,count,index){
  if(!Number.isInteger(count)||count<1||count>6||!Number.isInteger(index)||index<0||index>=count)throw Error('Selecione de 1 a 6 janelas locais.');
  const cols=Math.ceil(Math.sqrt(count)),rows=Math.ceil(count/cols),gap=8;
  const width=Math.floor((area.width-gap*(cols+1))/cols),height=Math.floor((area.height-gap*(rows+1))/rows);
  if(width<200||height<140)throw Error('Área útil insuficiente para esta grade.');
  return {x:area.x+gap+(index%cols)*(width+gap),y:area.y+gap+Math.floor(index/cols)*(height+gap),width,height};
}
export function demoDuration(seconds){if(!Number.isInteger(seconds)||seconds<0||seconds>3600)throw Error('Informe de 0 a 3600 segundos.');return seconds;}
