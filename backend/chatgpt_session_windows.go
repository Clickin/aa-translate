package main

import (
	"bytes"
	"errors"
	"math"
	"unsafe"

	"golang.org/x/sys/windows"
)

func protectSession(data []byte) ([]byte, error)   { return sessionDPAPI(data, true) }
func unprotectSession(data []byte) ([]byte, error) { return sessionDPAPI(data, false) }

func sessionDPAPI(data []byte, protect bool) ([]byte, error) {
	failure := errors.New("Windows ChatGPT 로그인 정보 보호 실패")
	if len(data) == 0 || uint64(len(data)) > math.MaxUint32 {
		return nil, failure
	}
	in := windows.DataBlob{Size: uint32(len(data)), Data: &data[0]}
	var out windows.DataBlob
	var err error
	// CurrentUser scope and no entropy match .NET ProtectedData.
	if protect {
		err = windows.CryptProtectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out)
	} else {
		err = windows.CryptUnprotectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out)
	}
	if err != nil {
		return nil, failure
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return bytes.Clone(unsafe.Slice(out.Data, out.Size)), nil
}
