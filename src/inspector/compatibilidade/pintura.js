onmessage = async ({data}) => {
  if (data.surface) {
    const brush=data.surface.getContext('2d');
    brush.fillStyle='#123456';
    brush.fillRect(0,0,32,32);
    const stamp=data.surface.transferToImageBitmap();
    brush.drawImage(stamp,0,0);
    postMessage({stamp},[stamp]);
    return;
  }
  const surface=new OffscreenCanvas(32,32);
  surface.getContext('2d').drawImage(data.stamp,0,0);
  data.stamp.close();
  try {
    const png=await surface.convertToBlob();
    postMessage({png});
  } catch(error) {postMessage({error:error.name});}
};
