self.onmessage = async ({ data: { lane, writerModule, generatorModule } }) => {
  try {
    const writer = await WebAssembly.instantiate(writerModule);
    const generator = await WebAssembly.instantiate(generatorModule, { writer: writer.exports });
    const length = generator.exports.generate(lane);
    const fragment = writer.exports.memory.buffer.slice(0, length);
    self.postMessage({ fragment }, [fragment]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
