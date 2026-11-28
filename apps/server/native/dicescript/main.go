package main

import (
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"strings"
	"unicode/utf8"

	ds "github.com/sealdice/dicescript"
)

const (
	maxInputBytes   = 512 * 1024
	maxDisplayRunes = 8192
	maxScopeBytes   = 64 * 1024
)

type request struct {
	Script  string   `json:"script"`
	Samples []uint64 `json:"samples,omitempty"`
	Scope   string   `json:"scope,omitempty"`
}

type value struct {
	Kind   string   `json:"kind"`
	Text   string   `json:"text"`
	Number *float64 `json:"number,omitempty"`
}

type response struct {
	Value   *value  `json:"value,omitempty"`
	Detail  string  `json:"detail,omitempty"`
	Scope   *string `json:"scope,omitempty"`
	Error   string  `json:"error,omitempty"`
	Limited bool    `json:"limited,omitempty"`
}

type sampledDiceSource struct {
	samples  []uint64
	fallback ds.DiceSource
}

func (source *sampledDiceSource) Uint64() uint64 {
	if len(source.samples) == 0 {
		return source.fallback.Uint64()
	}
	result := source.samples[0]
	source.samples = source.samples[1:]
	return result
}

func boundedText(s string) string {
	if utf8.RuneCountInString(s) <= maxDisplayRunes {
		return s
	}
	return string([]rune(s)[:maxDisplayRunes]) + "…"
}

func resultValue(result *ds.VMValue) *value {
	v := &value{Kind: "value", Text: boundedText(result.ToString())}
	if integer, ok := result.ReadInt(); ok {
		v.Kind = "integer"
		if integer >= -9007199254740991 && integer <= 9007199254740991 {
			n := float64(integer)
			v.Number = &n
		}
	} else if n, ok := result.ReadFloat(); ok {
		v.Kind = "float"
		if !math.IsInf(n, 0) && !math.IsNaN(n) {
			v.Number = &n
		}
	}
	return v
}

func evaluate(input request) (out response) {
	defer func() {
		if recover() != nil {
			out = response{Error: "DiceScript 无法完成这段脚本。"}
		}
	}()
	vm := ds.NewVM()
	vm.RandSrc = ds.NewCryptoDiceSource()
	if len(input.Samples) > 0 {
		vm.RandSrc = &sampledDiceSource{samples: input.Samples, fallback: vm.RandSrc}
	}
	vm.SetConfig(&ds.RollConfig{
		EnableDiceCoC: true, EnableDiceFate: true, EnableDiceWoD: true,
		EnableDiceDoubleCross: true, ParseExprLimit: 1000000, OpCountLimit: 30000,
		ParseErrorLanguage: 1,
	})
	if len(input.Scope) > 0 {
		if err := vm.Attrs.UnmarshalJSON([]byte(input.Scope)); err != nil {
			return response{Error: "DiceScript 变量无法读取。"}
		}
	}

	var statOperations []string
	vm.Config.CallbackSt = func(kind, name string, v, extra *ds.VMValue, operator, detail string) {
		if len(statOperations) >= 100 {
			return
		}
		if kind == "mod" {
			base, ok := vm.Attrs.Load(name)
			if !ok {
				base = ds.NewIntVal(0)
			}
			if sum := base.OpAdd(vm, v); sum != nil {
				vm.Attrs.Store(name, sum)
			}
			statOperations = append(statOperations, fmt.Sprintf("%s%s%s", name, operator, v.ToString()))
		} else if extra != nil {
			vm.Attrs.Store(name, v)
			statOperations = append(statOperations, fmt.Sprintf("%s=%s/%s", name, v.ToString(), extra.ToString()))
		} else {
			vm.Attrs.Store(name, v)
			statOperations = append(statOperations, fmt.Sprintf("%s=%s", name, v.ToString()))
		}
	}
	if err := vm.Run(input.Script); err != nil {
		message := err.Error()
		return response{
			Error: boundedText(message),
			Limited: strings.Contains(message, "算力") ||
				strings.Contains(message, "max number of expressions") ||
				strings.Contains(message, "骰子面数不为正整数") ||
				strings.Contains(message, "骰点次数不为正整数") ||
				strings.Contains(message, "执行栈到达溢出线"),
		}
	}
	if rest := strings.TrimSpace(vm.RestInput); rest != "" {
		return response{Error: boundedText(fmt.Sprintf("DiceScript 未识别的内容：%s", rest))}
	}
	detail := vm.GetDetailText()
	if len(statOperations) != 0 {
		detail = strings.Join(statOperations, " · ")
	}
	scope, err := vm.Attrs.ToJSON()
	if err != nil {
		return response{Error: "DiceScript 无法保存这次使用的变量。"}
	}
	if len(scope) > maxScopeBytes {
		return response{Error: "DiceScript 变量超过容量限制。", Limited: true}
	}
	scopeText := string(scope)
	return response{Value: resultValue(vm.Ret), Detail: boundedText(detail), Scope: &scopeText}
}

func main() {
	var input request
	decoder := json.NewDecoder(io.LimitReader(os.Stdin, maxInputBytes))
	out := response{Error: "DiceScript 请求无效。"}
	if err := decoder.Decode(&input); err == nil {
		out = evaluate(input)
	}
	if err := json.NewEncoder(os.Stdout).Encode(out); err != nil {
		os.Exit(1)
	}
}
