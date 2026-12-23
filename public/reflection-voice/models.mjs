// Only listed models may be fetched. No article text is sent to a remote service.
export const MODELS = Object.freeze([
  Object.freeze({id:'antalia', name:'Antalia', mb:64, license:'CC BY 4.0', source:'https://huggingface.co/ozgurguler/piper-tr-antalia-medium', model:'https://huggingface.co/ozgurguler/piper-tr-antalia-medium/resolve/main/tr_TR-antalia-medium.onnx', config:'https://huggingface.co/ozgurguler/piper-tr-antalia-medium/resolve/main/tr_TR-antalia-medium.onnx.json'}),
  Object.freeze({id:'ilkiz', name:'İlkiz', mb:64, license:'MIT (model card)', source:'https://huggingface.co/ilkeraktuna/piper-tts-tr-ilkiz-medium', model:'https://huggingface.co/ilkeraktuna/piper-tts-tr-ilkiz-medium/resolve/main/ilkiz.onnx', config:'https://huggingface.co/ilkeraktuna/piper-tts-tr-ilkiz-medium/resolve/main/ilkiz.onnx.json'}),
]);
export const CACHE_NAME = 'bk-reflection-voice-models-v2';
