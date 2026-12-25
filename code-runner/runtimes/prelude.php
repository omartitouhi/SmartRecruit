<?php
// php-cgi compilé en WebAssembly ne sait pas ouvrir php://stdin ni php://stderr : on les remplace.
final class PlatformStreams
{
    public $context;
    private $target = null;

    public function stream_open($path, $mode)
    {
        $name = strtolower(substr($path, 6));
        if ($name === 'stderr') {
            return true;
        }
        if ($name === 'stdin') {
            $this->target = fopen('/work/input', 'r');
        } else {
            stream_wrapper_restore('php');
            $this->target = fopen($path, $mode);
            stream_wrapper_unregister('php');
            stream_wrapper_register('php', self::class);
        }
        return (bool) $this->target;
    }

    public function stream_read($count) { return $this->target ? fread($this->target, $count) : ''; }

    public function stream_eof() { return !$this->target || feof($this->target); }

    public function stream_write($data)
    {
        if ($this->target) {
            return fwrite($this->target, $data);
        }
        error_log(rtrim($data, "\n"), 4);
        return strlen($data);
    }

    public function stream_flush() { return !$this->target || fflush($this->target); }

    public function stream_seek($offset, $whence) { return $this->target && fseek($this->target, $offset, $whence) === 0; }

    public function stream_tell() { return $this->target ? ftell($this->target) : 0; }

    public function stream_stat() { return $this->target ? fstat($this->target) : []; }

    public function stream_set_option($option, $first, $second) { return false; }

    public function stream_close() { if ($this->target) fclose($this->target); }
}

stream_wrapper_unregister('php');
stream_wrapper_register('php', PlatformStreams::class);
define('STDIN', fopen('php://stdin', 'r'));
define('STDOUT', fopen('php://output', 'w'));
define('STDERR', fopen('php://stderr', 'w'));
