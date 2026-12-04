using System.Buffers.Binary;

namespace ChartsHub.CloneHero.Visuals;

internal static class WavePcm
{
    private static readonly byte[] Riff = { 82, 73, 70, 70 }, Wave = { 87, 65, 86, 69 },
        FormatChunk = { 102, 109, 116, 32 }, DataChunk = { 100, 97, 116, 97 };
    internal static bool TryRead(byte[] bytes, out float[] samples, out int channels, out int rate)
    {
        samples = Array.Empty<float>(); channels = 0; rate = 0;
        if (bytes.Length < 44 || bytes.Length > 16 * 1024 * 1024
            || !bytes.AsSpan(0, 4).SequenceEqual(Riff) || !bytes.AsSpan(8, 4).SequenceEqual(Wave)) return false;
        uint declared = BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(4, 4));
        if (declared > bytes.Length - 8) return false;
        int end = checked((int)declared + 8), offset = 12, dataOffset = -1, dataLength = 0, format = 0, bits = 0, blockAlign = 0;
        uint byteRate = 0;
        bool foundFormat = false;
        for (int chunk = 0; chunk < 1024 && offset <= end - 8; chunk++)
        {
            var header = bytes.AsSpan(offset, 8);
            uint length = BinaryPrimitives.ReadUInt32LittleEndian(header[4..]);
            if (length > end - offset - 8) return false;
            int body = offset + 8;
            if (header[..4].SequenceEqual(FormatChunk))
            {
                if (foundFormat || length < 16) return false;
                var info = bytes.AsSpan(body, 16);
                format = BinaryPrimitives.ReadUInt16LittleEndian(info);
                channels = BinaryPrimitives.ReadUInt16LittleEndian(info[2..]);
                uint sampleRate = BinaryPrimitives.ReadUInt32LittleEndian(info[4..]);
                if (sampleRate is < 8000 or > 96000) return false;
                rate = (int)sampleRate;
                byteRate = BinaryPrimitives.ReadUInt32LittleEndian(info[8..]);
                blockAlign = BinaryPrimitives.ReadUInt16LittleEndian(info[12..]);
                bits = BinaryPrimitives.ReadUInt16LittleEndian(info[14..]);
                foundFormat = true;
            }
            else if (header[..4].SequenceEqual(DataChunk))
            {
                if (dataOffset >= 0 || length == 0) return false;
                dataOffset = body; dataLength = (int)length;
            }
            long next = (long)body + length + (length & 1);
            if (next > end) return false;
            offset = (int)next;
        }
        if (!foundFormat || dataOffset < 0 || channels is < 1 or > 2 || format is not (1 or 3)
            || format == 1 && bits is not (8 or 16 or 24 or 32) || format == 3 && bits != 32
            || blockAlign != channels * (bits / 8) || byteRate != rate * blockAlign || dataLength % blockAlign != 0) return false;
        int frames = dataLength / blockAlign;
        if (frames < 1 || frames > rate * 10) return false;
        samples = new float[frames * channels];
        var data = bytes.AsSpan(dataOffset, dataLength);
        int stride = bits / 8;
        for (int i = 0; i < samples.Length; i++)
        {
            var sample = data.Slice(i * stride, stride);
            float value;
            if (format == 3) value = BitConverter.Int32BitsToSingle(BinaryPrimitives.ReadInt32LittleEndian(sample));
            else if (bits == 8) value = (sample[0] - 128) / 128f;
            else if (bits == 16) value = BinaryPrimitives.ReadInt16LittleEndian(sample) / 32768f;
            else if (bits == 24)
            {
                int raw = sample[0] | sample[1] << 8 | sample[2] << 16;
                value = ((raw << 8) >> 8) / 8388608f;
            }
            else value = (float)(BinaryPrimitives.ReadInt32LittleEndian(sample) / 2147483648.0);
            if (!float.IsFinite(value)) { samples = Array.Empty<float>(); return false; }
            samples[i] = Math.Clamp(value, -1, 1);
        }
        return true;
    }
}
