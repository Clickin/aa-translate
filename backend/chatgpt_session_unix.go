//go:build !windows

package main

func protectSession(data []byte) ([]byte, error)   { return data, nil }
func unprotectSession(data []byte) ([]byte, error) { return data, nil }
