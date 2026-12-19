// Build with scripts/build-explorer.ps1 (x64). Out-of-process COM via the package surrogate.
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <shobjidl.h>
#include <shlwapi.h>
#include <strsafe.h>
#include <new>
static HMODULE module;
static LONG objects;
static const CLSID menuId={0x4572fa08,0x9704,0x4c67,{0xa0,0x77,0x91,0xbb,0xbb,0xa1,0x47,0xc9}};
static const wchar_t* titles[][5]={
 {L"Charles ile",L"Charles'a sor",L"Dönüştür",L"Gönder",L"Dosya Rafına Ekle"},
 {L"With Charles",L"Ask Charles",L"Convert",L"Send",L"Add to file shelf"},
 {L"Mit Charles",L"Charles fragen",L"Konvertieren",L"Senden",L"Zur Dateiablage hinzufügen"},
 {L"Avec Charles",L"Demander à Charles",L"Convertir",L"Envoyer",L"Ajouter au porte-fichiers"},
 {L"Con Charles",L"Preguntar a Charles",L"Convertir",L"Enviar",L"Añadir al estante"},
 {L"使用 Charles",L"询问 Charles",L"转换",L"发送",L"添加到文件架"}
};
static int lang(){
  switch(PRIMARYLANGID(GetUserDefaultUILanguage())){
    case LANG_TURKISH:return 0;case LANG_GERMAN:return 2;case LANG_FRENCH:return 3;
    case LANG_SPANISH:return 4;case LANG_CHINESE:return 5;default:return 1;
  }
}
static HRESULT launcher(wchar_t *path){
  DWORD n=GetModuleFileNameW(module,path,MAX_PATH);
  if(!n||n>=MAX_PATH||!PathRemoveFileSpecW(path)||!PathRemoveFileSpecW(path)||!PathRemoveFileSpecW(path))return E_FAIL;
  return PathAppendW(path,L"Charles.exe")?S_OK:E_FAIL;
}
#define REFCOUNT LONG refs=1; ULONG STDMETHODCALLTYPE AddRef() override{return InterlockedIncrement(&refs);} \
 ULONG STDMETHODCALLTYPE Release() override{ULONG n=InterlockedDecrement(&refs);if(!n)delete this;return n;}
struct Counted{Counted(){InterlockedIncrement(&objects);}~Counted(){InterlockedDecrement(&objects);}};
struct Menu final: IExplorerCommand, Counted{
  int id;
  Menu(int x):id(x){}
  REFCOUNT
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID i,void**o) override{
    *o=nullptr;if(i!=IID_IUnknown&&i!=IID_IExplorerCommand)return E_NOINTERFACE;
    *o=static_cast<IExplorerCommand*>(this);AddRef();return S_OK;
  }
  HRESULT STDMETHODCALLTYPE GetTitle(IShellItemArray*,LPWSTR*out) override{return SHStrDupW(titles[lang()][id],out);}
  HRESULT STDMETHODCALLTYPE GetIcon(IShellItemArray*,LPWSTR*out) override{
    *out=nullptr;if(id)return E_NOTIMPL;
    wchar_t p[MAX_PATH];if(FAILED(launcher(p)))return E_FAIL;return SHStrDupW(p,out);
  }
  HRESULT STDMETHODCALLTYPE GetToolTip(IShellItemArray*,LPWSTR*out) override{*out=nullptr;return E_NOTIMPL;}
  HRESULT STDMETHODCALLTYPE GetCanonicalName(GUID*out) override{*out=menuId;out->Data1+=id;return S_OK;}
  HRESULT STDMETHODCALLTYPE GetState(IShellItemArray*,BOOL,EXPCMDSTATE*out) override{*out=ECS_ENABLED;return S_OK;}
  HRESULT STDMETHODCALLTYPE GetFlags(EXPCMDFLAGS*out) override{*out=id?ECF_DEFAULT:ECF_HASSUBCOMMANDS;return S_OK;}
  HRESULT STDMETHODCALLTYPE EnumSubCommands(IEnumExplorerCommand**out) override;
  HRESULT STDMETHODCALLTYPE Invoke(IShellItemArray*items,IBindCtx*) override{
    if(!id||!items)return E_INVALIDARG;
    DWORD count=0;if(FAILED(items->GetCount(&count))||!count||count>256)return E_INVALIDARG;
    wchar_t app[MAX_PATH],args[32768];
    if(FAILED(launcher(app)))return E_FAIL;
    const wchar_t*actions[]={L"",L"ask",L"convert",L"share",L"rack"};
    StringCchPrintfW(args,32768,L"\"%ls\" --charles-files=%ls",app,actions[id]);
    for(DWORD k=0;k<count;k++){
      IShellItem*item=nullptr;if(FAILED(items->GetItemAt(k,&item)))return E_FAIL;
      LPWSTR path=nullptr;HRESULT hr=item->GetDisplayName(SIGDN_FILESYSPATH,&path);
      item->Release();if(FAILED(hr))return hr;
      bool safe=!wcschr(path,L'"')&&!PathIsRootW(path);
      if(safe) safe=SUCCEEDED(StringCchCatW(args,32768,L" \""))&&SUCCEEDED(StringCchCatW(args,32768,path))&&SUCCEEDED(StringCchCatW(args,32768,L"\""));
      CoTaskMemFree(path);if(!safe)return E_INVALIDARG;
    }
    STARTUPINFOW si={};si.cb=sizeof(si);PROCESS_INFORMATION pi={};
    if(!CreateProcessW(app,args,nullptr,nullptr,FALSE,0,nullptr,nullptr,&si,&pi))return HRESULT_FROM_WIN32(GetLastError());
    CloseHandle(pi.hThread);CloseHandle(pi.hProcess);return S_OK;
  }
};
struct Children final:IEnumExplorerCommand,Counted{
  REFCOUNT
  int pos=1;
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID i,void**o) override{
    *o=nullptr;if(i!=IID_IUnknown&&i!=IID_IEnumExplorerCommand)return E_NOINTERFACE;
    *o=static_cast<IEnumExplorerCommand*>(this);AddRef();return S_OK;
  }
  HRESULT STDMETHODCALLTYPE Next(ULONG count,IExplorerCommand**out,ULONG*got) override{
    if(!out||(!got&&count>1))return E_POINTER;
    ULONG n=0;while(n<count&&pos<=4)out[n++]=new Menu(pos++);
    if(got)*got=n;return n==count?S_OK:S_FALSE;
  }
  HRESULT STDMETHODCALLTYPE Reset() override{pos=1;return S_OK;}
  HRESULT STDMETHODCALLTYPE Skip(ULONG count) override{if(count>ULONG(5-pos)){pos=5;return S_FALSE;}pos+=count;return S_OK;}
  HRESULT STDMETHODCALLTYPE Clone(IEnumExplorerCommand**out) override{auto c=new Children;c->pos=pos;*out=c;return S_OK;}
};
HRESULT Menu::EnumSubCommands(IEnumExplorerCommand**out){*out=id?nullptr:new Children;return id?E_NOTIMPL:S_OK;}
struct Factory final:IClassFactory,Counted{
  REFCOUNT
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID i,void**o) override{
    *o=nullptr;if(i!=IID_IUnknown&&i!=IID_IClassFactory)return E_NOINTERFACE;
    *o=static_cast<IClassFactory*>(this);AddRef();return S_OK;
  }
  HRESULT STDMETHODCALLTYPE CreateInstance(IUnknown*outer,REFIID i,void**o) override{
    if(outer)return CLASS_E_NOAGGREGATION;
    auto m=new Menu(0);auto hr=m->QueryInterface(i,o);m->Release();return hr;
  }
  HRESULT STDMETHODCALLTYPE LockServer(BOOL lock) override{if(lock)InterlockedIncrement(&objects);else InterlockedDecrement(&objects);return S_OK;}
};
extern "C" __declspec(dllexport) HRESULT WINAPI DllGetClassObject(REFCLSID cls,REFIID i,void**o){
  if(cls!=menuId)return CLASS_E_CLASSNOTAVAILABLE;
  auto f=new Factory;auto hr=f->QueryInterface(i,o);f->Release();return hr;
}
extern "C" __declspec(dllexport) HRESULT WINAPI DllCanUnloadNow(){return objects?S_FALSE:S_OK;}
BOOL WINAPI DllMain(HINSTANCE h,DWORD reason,LPVOID){if(reason==DLL_PROCESS_ATTACH)module=h;return TRUE;}
